import {DatabaseSync} from 'node:sqlite';
import {getAddress,keccak256,toUtf8Bytes,Transaction,verifyTypedData} from 'ethers';
import {relayDomain,relayTypes,relayMessage,requestDigest,roundInterface} from '../../../packages/sdk/src/relay.js';
import {F} from '../../../packages/sdk/src/notes.js';

const layouts={
 enroll:[[13,7616]],substitute:[[13,7616],[13,7232]],submitDecision:[[16,7232]],redeem:[[10,7232]],reclaim:[[9,7232]]
};
function check(value){if(!value)throw Error('Invalid envelope');}
export function validate(request,allowed,now){
 check(request && Object.keys(request).sort().join(',')==='data,expires,id,launcher,signature,signer');
 check(typeof request.id==='string' && /^0x[a-f0-9]{64}$/.test(request.id));
 check(typeof request.data==='string' && /^0x[a-f0-9]{8,36000}$/.test(request.data));
 check(Number.isSafeInteger(request.expires)&&request.expires>now&&request.expires<=now+300);
 check(request.launcher===getAddress(request.launcher) && Object.hasOwn(allowed,request.launcher));
 const auth=verifyTypedData(relayDomain(request.launcher),relayTypes,relayMessage(request),request.signature);
 check(auth===request.signer);
 const parsed=roundInterface.parseTransaction({data:request.data});
 check(parsed && Object.hasOwn(layouts,parsed.name));
 check(roundInterface.encodeFunctionData(parsed.name,parsed.args)===request.data);
 layouts[parsed.name].forEach(([words,length],i)=>{
   const {inputs,proof}=parsed.args[i];
   check(inputs.length===words && proof.length===length*2+2 && inputs.every(x=>x<F));
   const domain=inputs[parsed.name==='submitDecision'?3:0];
   check(domain===BigInt(allowed[request.launcher].policy));
 });
 return requestDigest(request);
}

// These are hashes of public, contract-enforced operation identifiers, not
// witnesses. They suppress concurrent copies of the same single-use action.
export function publicOperationKeys(request){
 const parsed=roundInterface.parseTransaction({data:request.data}),a=parsed.args[0].inputs,scope=request.launcher.toLowerCase();
 const key=(kind,...values)=>keccak256(toUtf8Bytes([scope,kind,...values.map(String)].join('|')));
 if(parsed.name==='enroll'||parsed.name==='reclaim')return [key('funding',a[3])];
 if(parsed.name==='substitute'){
   const consent=parsed.args[1].inputs;
   return [key('funding',a[3]),key('replacement-slot',consent[1],consent[2])];
 }
 if(parsed.name==='redeem')return [key('terminal',a[2])];
 if(parsed.name==='submitDecision')return [key('decision',a[4],a[5],a[12])];
 throw Error('Unsupported operation');
}

// One dedicated signer and one process per database. No raw envelope, IP,
// signature, witness, caller wallet, or operation capability is persisted.
export class Relay {
 constructor(path,provider,signer,allowed,{gasPriceCap,depth=12,limit=12}){
   check(gasPriceCap>0n && Number.isSafeInteger(depth) && depth>0 && Number.isSafeInteger(limit)&&limit>0);
   this.provider=provider;this.signer=signer;this.allowed=allowed;
   this.cap=gasPriceCap;this.depth=depth;this.limit=limit;this.busy=false;
   this.db=new DatabaseSync(path);
   this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS ops (key TEXT PRIMARY KEY,digest TEXT UNIQUE,tx TEXT UNIQUE,created INTEGER,state TEXT,block TEXT,nonce INTEGER); CREATE INDEX IF NOT EXISTS created_idx ON ops(created)');
   // Older databases did not retain the reserved nonce. Preserve their rows;
   // legacy operations fail closed because their nonce is unknown.
   const columns=this.db.prepare('PRAGMA table_info(ops)').all().map(column=>column.name);
   for(const [name,type] of [['nonce','INTEGER'],['gasPrice','TEXT'],['gasLimit','TEXT'],['retryCount','INTEGER NOT NULL DEFAULT 0'],['lastRetry','INTEGER']]){
     if(!columns.includes(name))this.db.exec(`ALTER TABLE ops ADD COLUMN ${name} ${type}`);
   }
   // Keep a minimal, permanent nonce-to-transaction-hash reservation even
   // when terminal request records are purged. A deep reorg may lower pending.
   const existingClaims=Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='operation_claims'").get());
   this.db.exec('CREATE TABLE IF NOT EXISTS nonce_reservations (nonce INTEGER PRIMARY KEY,tx TEXT NOT NULL UNIQUE); CREATE TABLE IF NOT EXISTS relay_identity (id INTEGER PRIMARY KEY CHECK(id=1), signer TEXT NOT NULL, chain INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS operation_claims (key TEXT PRIMARY KEY,tx TEXT NOT NULL); CREATE INDEX IF NOT EXISTS claims_tx_idx ON operation_claims(tx); CREATE TABLE IF NOT EXISTS relay_metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
   // Older ledgers have no public-operation keys and cannot be reconstructed
   // from transaction hashes alone. Keep them readable, but do not guess.
   if(!existingClaims&&this.db.prepare('SELECT 1 FROM ops LIMIT 1').get())this.db.prepare("INSERT OR IGNORE INTO relay_metadata VALUES ('legacyClaims','unresolved')").run();
   for(const row of this.db.prepare('SELECT nonce,tx FROM ops WHERE nonce IS NOT NULL').all()){
     this.db.prepare('INSERT OR IGNORE INTO nonce_reservations(nonce,tx) VALUES (?,?)').run(row.nonce,row.tx);
     check(this.db.prepare('SELECT tx FROM nonce_reservations WHERE nonce=?').get(row.nonce)?.tx===row.tx);
   }
 }
 close(){this.db.close();}
 lookup(id){return this.db.prepare('SELECT * FROM ops WHERE key=?').get(keccak256(id));}
 async submit(request,now=Math.floor(Date.now()/1000)){
   let digest;
   try{digest=validate(request,this.allowed,now);}catch{return {status:422};}
   const known=this.lookup(request.id);
   if(known){
     if(known.digest!==digest)return {status:409};
     if(known.state==='unknown'&&known.nonce!==null&&known.gasPrice!==null&&known.gasLimit!==null){
       await this.retryUnknown(request,known,now);
     }
     return {status:202,id:request.id,tx:known.tx,state:this.lookup(request.id).state};
   }
   if(this.busy||this.db.prepare('SELECT COUNT(*) AS n FROM ops WHERE created>?').get(now-60).n>=this.limit)return {status:429};
   if(this.db.prepare("SELECT 1 FROM relay_metadata WHERE key='legacyClaims'").get())return {status:503};
   const keys=publicOperationKeys(request);
   if(keys.some(key=>this.db.prepare('SELECT 1 FROM operation_claims WHERE key=?').get(key)))return {status:409};
   this.busy=true;
   try{
     const p=this.provider,to=request.launcher;
     if(await p.send('eth_chainId',[])!=='0x61'||keccak256(await p.getCode(to))!==this.allowed[to].codeHash)return {status:503};
     const from=await this.signer.getAddress(),data=request.data;
     let identity=this.db.prepare('SELECT signer,chain FROM relay_identity WHERE id=1').get();
     if(!identity){
       // Never guess which signer owned an existing unbound ledger.
       if(this.db.prepare('SELECT 1 FROM ops LIMIT 1').get()||this.db.prepare('SELECT 1 FROM nonce_reservations LIMIT 1').get())return {status:503};
       this.db.prepare('INSERT OR IGNORE INTO relay_identity VALUES (1,?,97)').run(from);
       identity=this.db.prepare('SELECT signer,chain FROM relay_identity WHERE id=1').get();
     }
     if(identity.signer!==from||identity.chain!==97)return {status:503};
     const gasPrice=BigInt(await p.send('eth_gasPrice',[]));
     if(gasPrice>this.cap)return {status:503};
     let estimate;
     try{estimate=await p.estimateGas({from,to,data,value:0n,gasLimit:8000000n});}
     catch(err){return {status:err.code==='CALL_EXCEPTION'?422:503};}
     const gasLimit=estimate*12n/10n;
     if(gasLimit>8000000n)return {status:422};
     const nonce=await p.getTransactionCount(from,'pending');
     // A crash or transport failure can leave a signed transaction whose
     // broadcast status is unknown. Never sign another operation at its nonce.
     // The node's pending count may lag or forget a previously sent transaction.
     const conflict=this.db.prepare('SELECT 1 FROM nonce_reservations WHERE nonce>=? LIMIT 1').get(nonce);
     const legacy=this.db.prepare('SELECT 1 FROM ops WHERE nonce IS NULL LIMIT 1').get();
     if(conflict||legacy)return {status:503};
     if(await p.send('eth_chainId',[])!=='0x61'||request.expires<=Math.floor(Date.now()/1000))return {status:503};
     const signed=await this.signer.signTransaction({chainId:97,type:0,nonce,gasPrice,gasLimit,to,data,value:0n});
     const tx=Transaction.from(signed);
     check(tx.chainId===97n&&tx.to===to&&tx.from===from&&tx.data===data&&tx.value===0n&&tx.nonce===nonce&&tx.gasLimit===gasLimit&&tx.gasPrice===gasPrice);
     // Write the hash before dispatch. An ambiguous send is reconciled by hash,
     // never by replaying a possibly modified envelope.
     this.db.exec('BEGIN IMMEDIATE');
     try{
       this.db.prepare("INSERT INTO ops (key,digest,tx,created,state,block,nonce,gasPrice,gasLimit) VALUES (?,?,?,?,'unknown',NULL,?,?,?)").run(keccak256(request.id),digest,tx.hash,now,nonce,String(gasPrice),String(gasLimit));
       this.db.prepare('INSERT INTO nonce_reservations(nonce,tx) VALUES (?,?)').run(nonce,tx.hash);
       for(const key of keys)this.db.prepare('INSERT INTO operation_claims(key,tx) VALUES (?,?)').run(key,tx.hash);
       this.db.exec('COMMIT');
     }catch(error){this.db.exec('ROLLBACK');throw error;}
     try{
       const response=await p.broadcastTransaction(signed);
       if(response.hash===tx.hash)this.db.prepare("UPDATE ops SET state='pending' WHERE tx=?").run(tx.hash);
     }catch{}
     return {status:202,id:request.id,tx:tx.hash,state:this.lookup(request.id).state};
   }catch{return {status:503};}
   finally{this.busy=false;}
 }
 // A client may retry only its exact authenticated envelope while it is still
 // valid. Reconstruct the identical signed transaction, check its stored hash,
 // and cap retries. Neither signed bytes nor calldata are stored by the relay.
 async retryUnknown(request,op,now){
   if(this.busy||op.retryCount>=3||(op.lastRetry!==null&&now-op.lastRetry<10))return;
   this.busy=true;
   try{
     const p=this.provider,to=request.launcher,from=await this.signer.getAddress();
     const identity=this.db.prepare('SELECT signer,chain FROM relay_identity WHERE id=1').get();
     if(!identity||identity.signer!==from||identity.chain!==97||await p.send('eth_chainId',[])!=='0x61'||keccak256(await p.getCode(to))!==this.allowed[to].codeHash)return;
     const gasPrice=BigInt(op.gasPrice),gasLimit=BigInt(op.gasLimit);
     if(gasPrice>this.cap||gasLimit>8000000n||request.expires<=Math.floor(Date.now()/1000))return;
     const signed=await this.signer.signTransaction({chainId:97,type:0,nonce:op.nonce,gasPrice,gasLimit,to,data:request.data,value:0n});
     if(Transaction.from(signed).hash!==op.tx||await p.send('eth_chainId',[])!=='0x61'||request.expires<=Math.floor(Date.now()/1000))return;
     this.db.prepare('UPDATE ops SET retryCount=retryCount+1,lastRetry=? WHERE key=?').run(now,op.key);
     try{
       const result=await p.broadcastTransaction(signed);
       if(result.hash===op.tx)this.db.prepare("UPDATE ops SET state='pending' WHERE tx=?").run(op.tx);
     }catch{}
   }catch{}finally{this.busy=false;}
 }
 async status(id){
   if(!/^0x[a-f0-9]{64}$/.test(id))return {status:404};
   const op=this.lookup(id);if(!op)return {status:404};
   try{
     const p=this.provider;
     if(await p.send('eth_chainId',[])!=='0x61')return {status:503};
     const receipt=await p.getTransactionReceipt(op.tx);
     let state='unknown',block=op.block;
     if(receipt){
       const canonical=await p.send('eth_getBlockByNumber',['0x'+receipt.blockNumber.toString(16),false]);
       if(!canonical)return {status:503};
       if(canonical.hash!==receipt.blockHash)state='orphaned';
       else{
         block=canonical.hash;
         const depth=Number(BigInt(await p.send('eth_blockNumber',[])))-receipt.blockNumber+1;
         state=depth<this.depth?'pending':receipt.status===1?'confirmed':'reverted';
       }
     }else if(block)state='orphaned';
     else if(await p.getTransaction(op.tx))state='pending';
     this.db.exec('BEGIN IMMEDIATE');
     try{
       this.db.prepare('UPDATE ops SET state=?,block=? WHERE tx=?').run(state,block,op.tx);
       // Only a depth-confirmed revert releases a single-use public action for
       // a fresh proof. Pending/unknown/orphaned transactions remain reserved.
       if(state==='reverted')this.db.prepare('DELETE FROM operation_claims WHERE tx=?').run(op.tx);
       this.db.exec('COMMIT');
     }catch(error){this.db.exec('ROLLBACK');throw error;}
     return {status:200,tx:op.tx,state};
   }catch{return {status:503};}
 }
 // Unresolved operations must survive cleanup and restarts, otherwise a
 // delayed broadcast could be replaced by a later request using the same nonce.
 prune(now=Math.floor(Date.now()/1000)){this.db.prepare("DELETE FROM ops WHERE created<? AND nonce IS NOT NULL AND state IN ('confirmed','reverted')").run(now-86400);}
}
