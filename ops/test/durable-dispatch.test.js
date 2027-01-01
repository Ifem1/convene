import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,mkdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import * as age from 'age-encryption';
import {Wallet,Transaction} from 'ethers';
import {DurableDispatch,saveEncryptedJson,loadEncryptedJson,acquireRunLock} from '../lib/durable-dispatch.js';
const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});
test('dispatch journals encrypted signed bytes before an ambiguous send and retries exactly',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]},path=join(dir,'journal.json');
 let calls=0,rawSeen,receipt=null,builds=0;
 const provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>0,
  broadcastTransaction:async raw=>{calls++;const j=JSON.parse(readFileSync(path));assert.equal(j.transactions[0].state,'prepared');assert.equal(j.transactions[0].hash,Transaction.from(raw).hash);assert(!readFileSync(join(dir,j.transactions[0].file)).includes(Buffer.from(raw)));if(rawSeen)assert.equal(raw,rawSeen);else rawSeen=raw;if(calls===1)throw Error('ambiguous');return {hash:Transaction.from(raw).hash};},
  waitForTransaction:async()=>receipt,getTransactionReceipt:async()=>receipt,getBlock:async()=>({hash:'0x'+'ab'.repeat(32)}),getBlockNumber:async()=>13};
 const check=(label,tx)=>{assert.equal(label,'step');assert.equal(tx.value,0n);assert.equal(tx.to,'0x0000000000000000000000000000000000000001');};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:path,journal,checkTransaction:check});
 try{
  await assert.rejects(dispatch.step('step',wallet,async()=>{builds++;return {to:'0x0000000000000000000000000000000000000001',data:'0x',value:0n};}),/not confirmed/);
  assert.equal(calls,1);assert.equal(builds,1);assert.equal(statSync(join(dir,journal.transactions[0].file)).mode&0o077,0);
  await assert.rejects(dispatch.step('different',wallet,async()=>{throw Error('must not build');}),/previously prepared transaction/);
  receipt={hash:journal.transactions[0].hash,status:1,blockNumber:12,blockHash:'0x'+'ab'.repeat(32),gasUsed:21000n};
  await dispatch.step('step',wallet,async()=>{throw Error('must not rebuild');});assert.equal(calls,2);assert.equal(builds,1);
  await dispatch.step('step',wallet,async()=>{throw Error('must not rebuild');});assert.equal(calls,2);assert.equal(journal.transactions[0].state,'confirmed');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('dispatch refuses a wrong chain before building or signing',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom();let built=false;
 const dispatch=new DurableDispatch({provider:{send:async()=>'0x38'},identity,recipient,runDir:dir,journalPath:join(dir,'journal.json'),journal:{chainId:97,transactions:[]},checkTransaction:()=>{}});
 try{await assert.rejects(dispatch.step('x',wallet,async()=>{built=true;}),/Wrong chain/);assert.equal(built,false);}finally{rmSync(dir,{recursive:true,force:true});}
});


test('dispatch rejects concurrent steps from the same instance',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom();let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const dispatch=new DurableDispatch({provider:{send:async()=>{await gate;return '0x38';}},identity,recipient,runDir:dir,journalPath:join(dir,'journal.json'),journal:{chainId:97,transactions:[]},checkTransaction:()=>{}});
 try{const first=dispatch.step('a',wallet,async()=>{});await assert.rejects(dispatch.step('b',wallet,async()=>{}),/Another transaction step/);release();await assert.rejects(first,/Wrong chain/);}finally{release();rmSync(dir,{recursive:true,force:true});}
});


test('synthetic recovery material is encrypted and cannot be silently overwritten',async()=>{
 const dir=mkdtempSync(join(root,'material-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),path=join(dir,'material.age'),material={example:'synthetic test only',value:42n};
 try{await saveEncryptedJson(path,material,recipient);assert(!readFileSync(path).includes(Buffer.from('synthetic test only')));assert.deepEqual(await loadEncryptedJson(path,identity),{example:'synthetic test only',value:'42'});await assert.rejects(saveEncryptedJson(path,material,recipient));}finally{rmSync(dir,{recursive:true,force:true});}
});

test('a reverted transaction is persisted and never rebroadcast on resume',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]},path=join(dir,'journal.json');let calls=0,receipt;
 const provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>0,
  broadcastTransaction:async raw=>{calls++;receipt={hash:Transaction.from(raw).hash,status:0,blockNumber:12,blockHash:'0x'+'ab'.repeat(32),gasUsed:21000n};},
  waitForTransaction:async()=>receipt,getTransactionReceipt:async()=>receipt,getBlock:async()=>({hash:receipt.blockHash}),getBlockNumber:async()=>13};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:path,journal,checkTransaction:()=>{}});
 try{
  await assert.rejects(dispatch.step('revert',wallet,async()=>({to:'0x0000000000000000000000000000000000000001'})),/reverted/);
  assert.equal(JSON.parse(readFileSync(path)).transactions[0].state,'reverted');
  await assert.rejects(dispatch.step('revert',wallet,async()=>{throw Error('must not rebuild');}),/reverted/);
  await assert.rejects(dispatch.step('different',wallet,async()=>{throw Error('must not build');}),/manual recovery/);
  assert.equal(calls,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('run lock blocks another process and requires explicit release',async()=>{
 const dir=mkdtempSync(join(root,'lock-')),path=join(dir,'run.lock');let release;
 try{
  release=await acquireRunLock(path);assert.equal(statSync(path).mode&0o077,0);
  await assert.rejects(acquireRunLock(path),{code:'EEXIST'});
  await release();release=null;
  const again=await acquireRunLock(path);await again();
 }finally{if(release)await release();rmSync(dir,{recursive:true,force:true});}
});

test('asynchronous transaction validation rejects before signing or broadcast',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom();let sent=false;
 const provider={send:async()=> '0x61',broadcastTransaction:async()=>{sent=true;}};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:join(dir,'journal.json'),journal:{chainId:97,transactions:[]},checkTransaction:async()=>{throw Error('disallowed transaction');}});
 try{await assert.rejects(dispatch.step('bad',wallet,async()=>({to:'0x0000000000000000000000000000000000000001'})),/disallowed transaction/);assert.equal(sent,false);}finally{rmSync(dir,{recursive:true,force:true});}
});

test('a reorganization or lost confirmation depth blocks subsequent signing',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom();
 const entry={label:'prior',hash:'0x'+'12'.repeat(32),state:'confirmed',block:12,blockHash:'0x'+'ab'.repeat(32)},journal={chainId:97,transactions:[entry]};
 let blockHash=entry.blockHash,head=13,built=false;
 const provider={send:async()=> '0x61',getTransactionReceipt:async()=>({hash:entry.hash,status:1,blockNumber:12,blockHash}),getBlock:async()=>({hash:blockHash}),getBlockNumber:async()=>head};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:join(dir,'journal.json'),journal,checkTransaction:()=>{}});
 const build=async()=>{built=true;throw Error('must not build');};
 try{
  blockHash='0x'+'cd'.repeat(32);await assert.rejects(dispatch.step('next',wallet,build),/finalized transaction changed/);
  blockHash=entry.blockHash;head=12;await assert.rejects(dispatch.step('next',wallet,build),/lacks confirmation depth/);
  assert.equal(built,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('an orphaned prerequisite blocks rebroadcast of a prepared successor',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]},path=join(dir,'journal.json');
 let broadcasts=0,latestReceipt=null,orphan=false;
 const blockHash='0x'+'ab'.repeat(32),otherHash='0x'+'cd'.repeat(32);
 const receipts=new Map();
 const provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>broadcasts,
  broadcastTransaction:async raw=>{broadcasts++;const hash=Transaction.from(raw).hash;if(broadcasts===1){latestReceipt={hash,status:1,blockNumber:12,blockHash,gasUsed:21000n};receipts.set(hash,latestReceipt);}else latestReceipt=null;},
  waitForTransaction:async()=>latestReceipt,getTransactionReceipt:async hash=>receipts.get(hash)??null,getBlock:async()=>({hash:orphan?otherHash:blockHash}),getBlockNumber:async()=>13};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:path,journal,checkTransaction:()=>{}}),build=async()=>({to:'0x0000000000000000000000000000000000000001'});
 try{
  await dispatch.step('prior',wallet,build);
  await assert.rejects(dispatch.step('successor',wallet,build),/not confirmed/);assert.equal(broadcasts,2);
  orphan=true;await assert.rejects(dispatch.step('successor',wallet,async()=>{throw Error('must not rebuild');}),/finalized transaction changed/);
  assert.equal(broadcasts,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('budget validation blocks a signed candidate before persistence or broadcast',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]};let sent=false;
 const provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>0,broadcastTransaction:async()=>{sent=true;}};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:join(dir,'j.json'),journal,checkTransaction:()=>{},checkBudget:async()=>{throw Error('budget exceeded');}});
 try{await assert.rejects(dispatch.step('deposit',wallet,async()=>({to:'0x0000000000000000000000000000000000000001',value:1n})),/budget exceeded/);assert.equal(sent,false);assert.equal(journal.transactions.length,0);}finally{rmSync(dir,{recursive:true,force:true});}
});

test('cross-journal history blocks signing and blocks a prepared rebroadcast after a change',async()=>{
 const dir=mkdtempSync(join(root,'dispatch-')),identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]};let sent=0,blocked=true;
 const provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>0,broadcastTransaction:async()=>{sent++;},waitForTransaction:async()=>null};
 const dispatch=new DurableDispatch({provider,identity,recipient,runDir:dir,journalPath:join(dir,'j.json'),journal,checkTransaction:()=>{},checkHistory:async()=>{if(blocked)throw Error('history changed');}});
 const build=async()=>({to:'0x0000000000000000000000000000000000000001'});
 try{
  await assert.rejects(dispatch.step('step',wallet,build),/history changed/);assert.equal(journal.transactions.length,0);assert.equal(sent,0);
  blocked=false;await assert.rejects(dispatch.step('step',wallet,build),/not confirmed/);assert.equal(sent,1);
  blocked=true;await assert.rejects(dispatch.step('step',wallet,build),/history changed/);assert.equal(sent,1);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
