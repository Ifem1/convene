import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Wallet,keccak256} from 'ethers';
import {relayEnvelope} from '../../../packages/sdk/src/relay.js';
import {Relay,validate,publicOperationKeys} from '../src/relay.js';

const now=Math.floor(Date.now()/1000);
const launcher='0xF2d56940EAf6D7B643a213c5c175DE44c1B0f4B4';
const fixture=name=>readFileSync('contracts/fixtures/'+name).toString('hex');
const evidence={proof:'0x'+fixture('launch0.proof'),inputs:fixture('launch0.pub').match(/.{64}/g).map(x=>'0x'+x)};
// The provider in these nonce tests is synthetic; this altered marker is not a valid proof.
const unrelated={...evidence,inputs:evidence.inputs.map((x,i)=>i===2?'0x'+(2).toString(16).padStart(64,'0'):x)};
const allow={[launcher]:{policy:evidence.inputs[0],codeHash:keccak256('0x1111')}};
test('ephemeral signature covers exact calldata, domain and expiry. Reject overlong payloads and private extras',async()=>{
 const r=await relayEnvelope(launcher,'redeem',[evidence],now+120);
 assert.match(validate(r,allow,now),/^0x/);
 for(const change of [{extra:'forbidden'},{expires:now+119},{data:r.data+'00'},{signer:launcher}])
   assert.throws(()=>validate({...r,...change},allow,now));
 assert.throws(()=>validate(r,allow,now+121));
 const invalid=await relayEnvelope(launcher,'redeem',[{...evidence,inputs:[...evidence.inputs,0]}],now+100);
 assert.throws(()=>validate(invalid,allow,now));
});
test('synthetic transport failure after signing remains unknown, deduplicated and reorg-aware',async()=>{
 const r=await relayEnvelope(launcher,'redeem',[evidence],now+180);
 let dispatch=0,receipt=null,hash='abc',sent=[];
 const provider={
  send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1',eth_blockNumber:'0x10',eth_getBlockByNumber:{hash}}[method]),
  getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>1,
  broadcastTransaction:async raw=>{dispatch++;sent.push(raw);throw Error('no ack')},
  getTransactionReceipt:async()=>receipt,getTransaction:async()=>null
 };
 const relay=new Relay(':memory:',provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 try{
   const first=await relay.submit(r);
   assert.equal(first.status,202);assert.equal(first.state,'unknown');
   assert.deepEqual(await relay.submit(r),first);assert.equal(dispatch,2);
   assert.equal(sent[0],sent[1]);
   assert.equal(JSON.stringify(relay.lookup(r.id)).includes(r.data),false);
   assert.deepEqual(await relay.submit(r,now+1),first);assert.equal(dispatch,2);
   assert.deepEqual(await relay.submit(r,now+11),first);assert.equal(dispatch,3);
   assert.deepEqual(await relay.submit(r,now+21),first);assert.equal(dispatch,4);
   assert.deepEqual(await relay.submit(r,now+31),first);assert.equal(dispatch,4);
   assert.equal((await relay.submit({...r,data:r.data+'00'})).status,422);assert.equal((await relay.submit(r,now+181)).status,422);assert.equal(dispatch,4);
   receipt={blockNumber:1,blockHash:hash,status:1};
   assert.equal((await relay.status(r.id)).state,'confirmed');
   hash='def';assert.equal((await relay.status(r.id)).state,'orphaned');
   receipt=null;assert.equal((await relay.status(r.id)).state,'orphaned');
   relay.prune(now+86410);
   assert.equal((await relay.status(r.id)).state,'orphaned');
   receipt={blockNumber:1,blockHash:hash,status:1};
   assert.equal((await relay.status(r.id)).state,'confirmed');
   relay.prune(now+86410);
   assert.equal((await relay.status(r.id)).status,404);
 }finally{relay.close()}
});


test('ambiguous nonce survives restart and cleanup; later requests wait until the node advances',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'convene-relay-')),path=join(dir,'relay.sqlite');
 const signer=Wallet.createRandom(),a=await relayEnvelope(launcher,'redeem',[evidence],now+180),b=await relayEnvelope(launcher,'redeem',[unrelated],now+180);
 let pending=7,dispatch=0,sent=[];
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1'}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>pending,broadcastTransaction:async raw=>{dispatch++;sent.push(raw);throw Error('ambiguous')}};
 let relay=new Relay(path,provider,signer,allow,{gasPriceCap:2n});
 try{
   const first=await relay.submit(a);assert.equal(first.state,'unknown');assert.equal(dispatch,1);
   relay.prune(now+86410);assert.equal(relay.lookup(a.id).state,'unknown');
   relay.close();relay=new Relay(path,provider,signer,allow,{gasPriceCap:2n});
   assert.equal((await relay.submit(a)).state,'unknown');assert.equal(dispatch,2);assert.equal(sent[0],sent[1]);
   assert.equal((await relay.submit(b)).status,503);assert.equal(dispatch,2);
   pending=8;assert.equal((await relay.submit(b)).state,'unknown');assert.equal(dispatch,3);
 }finally{relay.close();rmSync(dir,{recursive:true,force:true});}
});

test('an unresolved operation from the previous database schema blocks nonce reuse',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'convene-relay-')),path=join(dir,'relay.sqlite');
 const db=new DatabaseSync(path);
 db.exec("CREATE TABLE ops (key TEXT PRIMARY KEY,digest TEXT UNIQUE,tx TEXT UNIQUE,created INTEGER,state TEXT,block TEXT); INSERT INTO ops VALUES ('old','digest','tx',0,'unknown',NULL)");db.close();
 let dispatch=0;const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1'}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>0,broadcastTransaction:async()=>{dispatch++}};
 const relay=new Relay(path,provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 try{
   const r=await relayEnvelope(launcher,'redeem',[evidence],now+180);
   assert.equal((await relay.submit(r)).status,503);assert.equal(dispatch,0);
   assert.equal(relay.db.prepare('SELECT COUNT(*) n FROM relay_identity').get().n,0);
   relay.prune(now+86410);assert.equal(relay.db.prepare('SELECT COUNT(*) n FROM ops').get().n,1);
 }finally{relay.close();rmSync(dir,{recursive:true,force:true});}
});

test('a nonce stays reserved after terminal cleanup and a deep reorganization',async()=>{
 const first=await relayEnvelope(launcher,'redeem',[evidence],now+180),next=await relayEnvelope(launcher,'redeem',[unrelated],now+180);
 let pending=4,dispatch=0,receipt=null;
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1',eth_blockNumber:'0x20',eth_getBlockByNumber:{hash:'canonical'}}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>pending,broadcastTransaction:async()=>{dispatch++;throw Error('ambiguous')},getTransactionReceipt:async()=>receipt,getTransaction:async()=>null};
 const relay=new Relay(':memory:',provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 try{
  assert.equal((await relay.submit(first)).state,'unknown');
  receipt={blockNumber:1,blockHash:'canonical',status:1};
  assert.equal((await relay.status(first.id)).state,'confirmed');
  relay.prune(now+86410);assert.equal(relay.lookup(first.id),undefined);
  // A deep reorg or lagging node exposes the old pending nonce again.
  assert.equal((await relay.submit(next)).status,503);assert.equal(dispatch,1);
  pending=5;assert.equal((await relay.submit(next)).state,'unknown');assert.equal(dispatch,2);
 }finally{relay.close();}
});

test('a persistent ledger refuses a different relay signer',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'convene-relay-')),path=join(dir,'relay.sqlite');
 const a=await relayEnvelope(launcher,'redeem',[evidence],now+180),b=await relayEnvelope(launcher,'redeem',[unrelated],now+180);
 let dispatch=0;
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1'}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>0,broadcastTransaction:async()=>{dispatch++;throw Error('ambiguous')}};
 let relay=new Relay(path,provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 try{
  assert.equal((await relay.submit(a)).state,'unknown');relay.close();
  relay=new Relay(path,provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
  assert.equal((await relay.submit(b)).status,503);assert.equal(dispatch,1);
 }finally{relay.close();rmSync(dir,{recursive:true,force:true});}
});


test('unknown retry refuses altered stored gas parameters',async()=>{
 const r=await relayEnvelope(launcher,'redeem',[evidence],now+180);let dispatch=0;
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1'}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>0,broadcastTransaction:async()=>{dispatch++;throw Error('no acknowledgement')}};
 const relay=new Relay(':memory:',provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 try{
  assert.equal((await relay.submit(r)).state,'unknown');assert.equal(dispatch,1);
  relay.db.prepare("UPDATE ops SET gasLimit='1'").run();
  assert.equal((await relay.submit(r)).state,'unknown');assert.equal(dispatch,1);
  assert.equal(relay.lookup(r.id).retryCount,0);
 }finally{relay.close();}
});


test('different envelope IDs cannot duplicate a public single-use action while pending',async()=>{
 const a=await relayEnvelope(launcher,'redeem',[evidence],now+180),copy=await relayEnvelope(launcher,'redeem',[evidence],now+180);
 let dispatch=0,pending=0,receipt=null,hash='0x'+'ab'.repeat(32);
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1',eth_blockNumber:'0x20',eth_getBlockByNumber:{hash}}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>pending,broadcastTransaction:async()=>{dispatch++;throw Error('ambiguous')},getTransactionReceipt:async()=>receipt,getTransaction:async()=>null};
 const relay=new Relay(':memory:',provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 try{
  assert.equal((await relay.submit(a)).state,'unknown');assert.equal(dispatch,1);
  assert.deepEqual(await relay.submit(copy),{status:409});assert.equal(dispatch,1);
  receipt={blockNumber:1,blockHash:hash,status:0};assert.equal((await relay.status(a.id)).state,'reverted');
  pending=1;assert.equal((await relay.submit(copy)).state,'unknown');assert.equal(dispatch,2);
 }finally{relay.close();}
});


test('funding enrollment and unenrolled refund share the relay reservation domain',async()=>{
 const load=name=>({proof:'0x'+fixture(name+'.proof'),inputs:fixture(name+'.pub').match(/.{64}/g).map(x=>'0x'+x)});
 const enrollment=load('enroll0'),refund=load('reclaim');refund.inputs[3]=enrollment.inputs[3];
 const a=await relayEnvelope(launcher,'enroll',[enrollment],now+180),b=await relayEnvelope(launcher,'reclaim',[refund],now+180);
 assert.deepEqual(publicOperationKeys(a),publicOperationKeys(b));
});

test('decision and replacement reservations use the public pass, slot and version',async()=>{
 const load=name=>({proof:'0x'+fixture(name+'.proof'),inputs:fixture(name+'.pub').match(/.{64}/g).map(x=>'0x'+x)});
 const decision0=await relayEnvelope(launcher,'submitDecision',[load('d0-0')],now+180);
 const decision1=await relayEnvelope(launcher,'submitDecision',[load('d0-1')],now+180);
 assert.notDeepEqual(publicOperationKeys(decision0),publicOperationKeys(decision1));
 const successor=load('replace'),authorization=load('consent');
 const first=await relayEnvelope(launcher,'substitute',[successor,authorization],now+180);
 successor.inputs[3]='0x'+(2).toString(16).padStart(64,'0');
 const competing=await relayEnvelope(launcher,'substitute',[successor,authorization],now+180);
 const a=publicOperationKeys(first),b=publicOperationKeys(competing);
 assert.notEqual(a[0],b[0]);assert.equal(a[1],b[1]);
});
