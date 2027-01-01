// Chain-97 synthetic journey helper. Secrets and signed transactions remain in
// restricted encrypted storage. The journal is local and may contain transaction
// hashes that are not yet public. Not a production relayer.
import {open,readFile,rename,unlink} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import * as age from 'age-encryption';
import {Transaction,getAddress} from 'ethers';

async function syncDirectory(path){const dir=await open(path,'r');try{await dir.sync();}finally{await dir.close();}}
async function atomicJson(path,value){
 const tmp=path+'.'+process.pid+'.tmp',file=await open(tmp,'wx',0o600);
 try{await file.writeFile(JSON.stringify(value,null,2)+'\n');await file.sync();}finally{await file.close();}
 await rename(tmp,path);await syncDirectory(dirname(path));
}
async function encryptedWrite(path,value,recipient){
 const e=new age.Encrypter();e.addRecipient(recipient);const bytes=await e.encrypt(value);
 const f=await open(path,'wx',0o600);try{await f.writeFile(bytes);await f.sync();}finally{await f.close();}await syncDirectory(dirname(path));
}
async function decryptedRead(path,identity){const d=new age.Decrypter();d.addIdentity(identity);return d.decrypt(await readFile(path),'text');}
export async function saveEncryptedJson(path,value,recipient){await encryptedWrite(path,JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v),recipient);}
export async function loadEncryptedJson(path,identity){return JSON.parse(await decryptedRead(path,identity));}

// An existing lock must be investigated manually, including after a crash.
// Never automatically remove a lock based only on a PID, which may be reused.
export async function acquireRunLock(path){
 const file=await open(path,'wx',0o600);
 try{await file.writeFile(JSON.stringify({pid:process.pid,createdAt:new Date().toISOString()})+'\n');await file.sync();await syncDirectory(dirname(path));}
 catch(error){await file.close();await unlink(path).catch(()=>{});throw error;}
 let released=false;
 return async()=>{if(released)throw Error('Run lock already released');released=true;await file.close();await unlink(path);await syncDirectory(dirname(path));};
}

export class DurableDispatch{
 constructor({provider,identity,recipient,runDir,journalPath,journal,gasPriceCap=1000000000n,gasLimitCap=9000000n,confirmations=2,checkTransaction,checkBudget,checkHistory}){
  if(!provider||!identity||!recipient||!runDir||!journalPath||!journal||journal.chainId!==97||!Array.isArray(journal.transactions)||typeof checkTransaction!=='function'||(checkBudget!==undefined&&typeof checkBudget!=='function')||(checkHistory!==undefined&&typeof checkHistory!=='function')||gasPriceCap<=0n||gasLimitCap<=0n||!Number.isSafeInteger(confirmations)||confirmations<1)throw Error('Invalid dispatch configuration');
  if(new Set(journal.transactions.map(entry=>entry.label)).size!==journal.transactions.length||new Set(journal.transactions.map(entry=>entry.hash)).size!==journal.transactions.length)throw Error('Duplicate journal entries');
  Object.assign(this,{provider,identity,recipient,runDir,journalPath,journal,gasPriceCap,gasLimitCap,confirmations,checkTransaction,checkBudget,checkHistory});this.busy=false;
 }
 async save(){await atomicJson(this.journalPath,this.journal);}
 async checkFinalized(entry){
  const p=this.provider,r=await p.getTransactionReceipt(entry.hash),block=r&&await p.getBlock(r.blockNumber);
  const expected=entry.state==='confirmed'?1:0;
  if(!r||r.hash!==entry.hash||r.status!==expected||r.blockNumber!==entry.block||r.blockHash!==entry.blockHash||block?.hash!==r.blockHash)throw Error('Previously finalized transaction changed');
  const head=await p.getBlockNumber();
  if(head-r.blockNumber+1<this.confirmations)throw Error('Previously finalized transaction lacks confirmation depth');
  return r;
 }
 async step(label,wallet,build){
  if(this.busy)throw Error('Another transaction step is active');this.busy=true;
  try{return await this.runStep(label,wallet,build);}finally{this.busy=false;}
 }
 async runStep(label,wallet,build){
  if(typeof label!=='string'||!label||!wallet||typeof build!=='function')throw Error('Invalid step');
  const p=this.provider;if(await p.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
  const from=getAddress(await wallet.getAddress()),index=this.journal.transactions.findIndex(x=>x.label===label);
  let entry=index<0?undefined:this.journal.transactions[index],raw;
  // Recheck every earlier step even when resuming a prepared transaction. A
  // reorganization of a prerequisite must block rebroadcast of its successor.
  const earlier=index<0?this.journal.transactions:this.journal.transactions.slice(0,index);
  if(earlier.some(x=>x.state==='prepared'))throw Error('A previously prepared transaction is unresolved');
  if(earlier.some(x=>x.state==='reverted'))throw Error('A reverted transaction requires manual recovery');
  for(const prior of earlier){
   if(prior.state!=='confirmed')throw Error('Invalid journal entry');
   await this.checkFinalized(prior);
  }
  if(this.checkHistory)await this.checkHistory(entry?.hash);
  if(entry){
   if(!/^0x[0-9a-f]{64}$/.test(entry.hash)||entry.file!=='signed-'+entry.hash.slice(2)+'.age'||!['prepared','confirmed','reverted'].includes(entry.state))throw Error('Invalid journal entry');
   raw=await decryptedRead(join(this.runDir,entry.file),this.identity);
   const parsed=Transaction.from(raw);if(parsed.hash!==entry.hash||parsed.chainId!==97n||parsed.from!==from)throw Error('Journal transaction mismatch');
   await this.checkTransaction(label,{from,to:parsed.to,data:parsed.data,value:parsed.value});
  }else{
   // An unresolved signed transaction must be resolved before a different
   // transaction is signed, even if an RPC reports a stale pending nonce.
   const request=await build();if(!request)throw Error('Missing transaction');
   const to=getAddress(request.to),data=request.data??'0x',value=BigInt(request.value??0);
   await this.checkTransaction(label,{from,to,data,value});
   const gasPrice=BigInt(await p.send('eth_gasPrice',[]));if(gasPrice<=0n||gasPrice>this.gasPriceCap)throw Error('Gas price outside limit');
   const estimate=await p.estimateGas({from,to,data,value}),gasLimit=(estimate*12n+9n)/10n;
   if(gasLimit>this.gasLimitCap)throw Error('Gas estimate outside limit');
   const nonce=await p.getTransactionCount(from,'pending');
   if(await p.send('eth_chainId',[])!=='0x61')throw Error('Chain changed');
   raw=await wallet.signTransaction({chainId:97,type:0,nonce,gasPrice,gasLimit,to,data,value});
   const parsed=Transaction.from(raw);
   if(parsed.chainId!==97n||parsed.from!==from||parsed.to!==to||parsed.data!==data||parsed.value!==value||parsed.nonce!==nonce||parsed.gasPrice!==gasPrice||parsed.gasLimit!==gasLimit)throw Error('Signed transaction mismatch');
   if(this.checkBudget)await this.checkBudget(raw);
   const file='signed-'+parsed.hash.slice(2)+'.age';await encryptedWrite(join(this.runDir,file),raw,this.recipient);
   entry={label,hash:parsed.hash,file,state:'prepared'};this.journal.transactions.push(entry);await this.save();
  }
  if(entry.state==='confirmed'||entry.state==='reverted'){
   const r=await this.checkFinalized(entry);
   if(entry.state==='reverted')throw Error('Transaction reverted; manual recovery required');
   return r;
  }
  // The exact signed bytes and hash were stored before this dispatch. A retry
  // can only rebroadcast those same bytes, never create a new nonce silently.
  if(this.checkBudget)await this.checkBudget(raw);
  if(this.checkHistory)await this.checkHistory(entry.hash);
  try{await p.broadcastTransaction(raw);}catch{}
  const receipt=await p.waitForTransaction(entry.hash,this.confirmations,180000);
  if(!receipt||receipt.hash!==entry.hash||![0,1].includes(receipt.status))throw Error('Transaction not confirmed successfully');
  const block=await p.getBlock(receipt.blockNumber);
  if(!block||block.hash!==receipt.blockHash||await p.send('eth_chainId',[])!=='0x61')throw Error('Confirmation changed');
  Object.assign(entry,{state:receipt.status===1?'confirmed':'reverted',block:receipt.blockNumber,blockHash:receipt.blockHash,gasUsed:String(receipt.gasUsed)});await this.save();
  if(receipt.status===0)throw Error('Transaction reverted; manual recovery required');
  return receipt;
 }
}
