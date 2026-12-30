import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import * as age from 'age-encryption';
import {Wallet,Transaction} from 'ethers';
import {JournaledJourney} from '../lib/journaled-journey.js';

const to='0x0000000000000000000000000000000000000022';
test('journey restores the exact encrypted intent and signed transaction after lost acknowledgement',async()=>{
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});const dir=mkdtempSync(join(root,'journey-'));
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]},path=join(dir,'journal.json');
 let calls=0,builds=0,rawSeen,receipt=null;
 const provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>0,
  broadcastTransaction:async raw=>{calls++;if(rawSeen)assert.equal(raw,rawSeen);else rawSeen=raw;if(calls===1)throw Error('lost acknowledgement');},
  waitForTransaction:async()=>receipt,getTransactionReceipt:async()=>receipt,getBlock:async()=>({hash:'0x'+'ab'.repeat(32)}),getBlockNumber:async()=>13};
 const authorize=(label,tx)=>{if(label!=='deposit-0'||tx.from!==wallet.address||tx.to!==to||tx.value!=='1'||tx.data!=='0x')throw Error('Unauthorized intent');};
 const options={provider,identity,recipient,runDir:dir,journalPath:path,authorize,confirmations:2};
 try{
  const journey=new JournaledJourney({...options,journal});
  await assert.rejects(journey.step('deposit-0',wallet,async()=>{builds++;return {to,value:1n};}),/not confirmed/);
  let otherBuilt=false;await assert.rejects(journey.step('other',wallet,async()=>{otherBuilt=true;}),/unresolved/);assert.equal(otherBuilt,false);
  const saved=JSON.parse(readFileSync(path)),hash=saved.transactions[0].hash;
  assert.equal(Transaction.from(rawSeen).hash,hash);assert(!readFileSync(join(dir,'intent-deposit-0.age')).includes(Buffer.from(wallet.address)));
  receipt={hash,status:1,blockNumber:12,blockHash:'0x'+'ab'.repeat(32),gasUsed:21000n};
  const resumed=new JournaledJourney({...options,journal:saved});
  await resumed.step('deposit-0',wallet,async()=>{throw Error('must not rebuild');});
  assert.equal(builds,1);assert.equal(calls,2);assert.equal(saved.transactions[0].state,'confirmed');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('journey checks chain and authorization before creating an intent',async()=>{
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});const dir=mkdtempSync(join(root,'journey-'));
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom();let built=false;
 try{
  const j=new JournaledJourney({provider:{send:async()=>'0x38'},identity,recipient,runDir:dir,journalPath:join(dir,'j.json'),journal:{chainId:97,transactions:[]},authorize:()=>{}});
  await assert.rejects(j.step('x',wallet,async()=>{built=true;}),/Wrong chain/);assert.equal(built,false);
  const k=new JournaledJourney({provider:{send:async()=>'0x61'},identity,recipient,runDir:dir,journalPath:join(dir,'j.json'),journal:{chainId:97,transactions:[]},authorize:()=>{throw Error('Denied');}});
  await assert.rejects(k.step('x',wallet,async()=>({to,value:1n})),/Denied/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
