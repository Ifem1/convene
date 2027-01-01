import test from 'node:test';
import assert from 'node:assert/strict';
import {Wallet} from 'ethers';
import {assessTransactionBudget} from '../lib/transaction-budget.js';

test('budget conservatively includes multiple signers, journaled transactions and an exact retry',async()=>{
 const a=Wallet.createRandom(),b=Wallet.createRandom(),to='0x0000000000000000000000000000000000000022';
 const sign=(wallet,nonce,value=1n,chainId=97)=>wallet.signTransaction({chainId,type:0,nonce,to,value,gasLimit:21000n,gasPrice:10n,data:'0x'});
 const first=await sign(a,0),second=await sign(a,1,2n),third=await sign(b,0,3n),otherNonce=await sign(a,0,4n),wrongChain=await sign(b,1,1n,56);
 const policy={chainId:97,totalMaximumCostWei:'630006',senders:[{address:a.address,maximumCostWei:'420003'},{address:b.address,maximumCostWei:'210003'}]};
 assert.equal(assessTransactionBudget(third,[first,second],policy).totalMaximumCostWei,630006n);
 assert.equal(assessTransactionBudget(third,[first,second,third],policy).totalMaximumCostWei,630006n);
 assert.throws(()=>assessTransactionBudget(third,[first,first],policy),/Duplicate budget/);
 assert.throws(()=>assessTransactionBudget(otherNonce,[first],policy),/Conflicting budget nonce/);
 assert.throws(()=>assessTransactionBudget(wrongChain,[first],policy),/Invalid budget transaction/);
 assert.throws(()=>assessTransactionBudget(third,[first,second],{...policy,totalMaximumCostWei:'630005'}),/budget exceeded/);
 assert.throws(()=>assessTransactionBudget(third,[first,second],{...policy,senders:[{address:a.address,maximumCostWei:'420002'},{address:b.address,maximumCostWei:'210003'}]}),/budget exceeded/);
 assert.throws(()=>assessTransactionBudget(third,[first],{...policy,senders:[policy.senders[0]]}),/Sender outside budget/);
});

test('journal budget reads restricted encrypted records from both required journals',async()=>{
 const {mkdtempSync,mkdirSync,writeFileSync,rmSync,chmodSync}=await import('node:fs'),{join}=await import('node:path');
 const age=await import('age-encryption'),{Transaction}=await import('ethers'),{createJournalBudgetChecker}=await import('../lib/transaction-budget.js');
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});const dir=mkdtempSync(join(root,'budget-'));
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),to='0x0000000000000000000000000000000000000022';
 const sign=nonce=>wallet.signTransaction({chainId:97,type:0,nonce,to,value:1n,gasLimit:21000n,gasPrice:10n});
 const first=await sign(0),next=await sign(1),hash=Transaction.from(first).hash,file='signed-'+hash.slice(2)+'.age';
 const enc=new age.Encrypter();enc.addRecipient(recipient);writeFileSync(join(dir,file),await enc.encrypt(first),{mode:0o600});
 const journey=join(dir,'journey-journal.json'),recovery=join(dir,'recovery-journal.json');
 writeFileSync(journey,JSON.stringify({chainId:97,transactions:[{hash,file,state:'confirmed'}]}),{mode:0o600});writeFileSync(recovery,JSON.stringify({chainId:97,transactions:[]}),{mode:0o600});
 const policy={chainId:97,totalMaximumCostWei:'420002',senders:[{address:wallet.address,maximumCostWei:'420002'}]};
 const checker=createJournalBudgetChecker({runDir:dir,journalNames:['journey-journal.json','recovery-journal.json'],identity,policy});
 try{
  policy.totalMaximumCostWei='999999999';assert.equal((await checker(next)).totalMaximumCostWei,420002n);
  writeFileSync(recovery,JSON.stringify({chainId:97,transactions:[{hash,file,state:'prepared'}]}));await assert.rejects(checker(next),/Duplicate budget/);
  writeFileSync(recovery,JSON.stringify({chainId:97,transactions:[]}));chmodSync(journey,0o644);await assert.rejects(checker(next),/Unsafe budget file/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('dispatch with a journal budget resumes the same prepared transaction without charging it twice',async()=>{
 const {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync}=await import('node:fs'),{join}=await import('node:path');
 const age=await import('age-encryption'),{Transaction}=await import('ethers'),{createJournalBudgetChecker}=await import('../lib/transaction-budget.js'),{DurableDispatch}=await import('../lib/durable-dispatch.js');
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});const dir=mkdtempSync(join(root,'budget-dispatch-'));
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom(),journal={chainId:97,transactions:[]};
 const path=join(dir,'journey-journal.json');writeFileSync(path,JSON.stringify(journal),{mode:0o600});writeFileSync(join(dir,'recovery-journal.json'),JSON.stringify(journal),{mode:0o600});
 const policy={chainId:97,totalMaximumCostWei:'25201',senders:[{address:wallet.address,maximumCostWei:'25201'}]},checkBudget=createJournalBudgetChecker({runDir:dir,journalNames:['journey-journal.json','recovery-journal.json'],identity,policy});
 let sent=0,receipt=null;const blockHash='0x'+'ab'.repeat(32),provider={send:async method=>method==='eth_chainId'?'0x61':'0x1',estimateGas:async()=>21000n,getTransactionCount:async()=>0,
  broadcastTransaction:async raw=>{sent++;receipt=sent===2?{hash:Transaction.from(raw).hash,status:1,blockNumber:12,blockHash,gasUsed:21000n}:null;},waitForTransaction:async()=>receipt,getTransactionReceipt:async()=>receipt,getBlock:async()=>({hash:blockHash}),getBlockNumber:async()=>13};
 try{
  const options={provider,identity,recipient,runDir:dir,journalPath:path,checkTransaction:()=>{},checkBudget},first=new DurableDispatch({...options,journal});
  await assert.rejects(first.step('deposit',wallet,async()=>({to:'0x0000000000000000000000000000000000000022',value:1n})),/not confirmed/);
  const resumed=new DurableDispatch({...options,journal:JSON.parse(readFileSync(path))});await resumed.step('deposit',wallet,async()=>{throw Error('must not rebuild');});assert.equal(sent,2);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
