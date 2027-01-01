// Experimental same-host synthetic recovery, restricted to a local chain-97
// Anvil fork. It is not a live-Testnet runner or an owner handover mechanism.
// Keep this directory and its journal private: even transaction hashes may
// reveal relationships before broadcast. Never log its decrypted contents.
import {readFile,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet,Interface,Transaction,getAddress,keccak256} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {readMatchedRound} from '../packages/sdk/src/snapshot.js';
import {policyData} from '../packages/sdk/src/protocol.js';
import {readMatchedPaymentHistory} from '../packages/sdk/src/payment-history.js';
import {DurableDispatch,acquireRunLock,loadEncryptedJson} from './lib/durable-dispatch.js';
import {planRecovery,validateRecoveryCall,buildRecoveryCall} from './lib/recovery-plan.js';
import {createJournalBudgetChecker} from './lib/transaction-budget.js';

async function privateFile(path){const s=await lstat(path);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('Unsafe recovery file permissions');return readFile(path);}
async function main(){
 const dir=resolve(process.argv[2]??''),url=process.env.CONVENE_ANVIL_RPC;
 if(process.argv.length!==3||!url||!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(url))throw Error('Expected local fork and private run directory');
 const stat=await lstat(dir);if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077))throw Error('Unsafe recovery directory');
 const release=await acquireRunLock(join(dir,'run.lock'));
 const p=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1}),q=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1});p.pollingInterval=300;
 try{
  const info=await p.send('anvil_nodeInfo',[]);
  if(await p.send('eth_chainId',[])!=='0x61'||Number(info?.environment?.chainId)!==97||!info?.forkConfig?.forkUrl)throw Error('Expected chain-97 Anvil fork');
  const identity=(await privateFile(join(dir,'identity'))).toString('utf8'),recipient=await age.identityToRecipient(identity);
  await privateFile(join(dir,'material.age'));const material=await loadEncryptedJson(join(dir,'material.age'),identity);
  if(material.version!==1||material.chainId!==97||!Array.isArray(material.entries)||!/^([1-9][0-9]{0,19})$/.test(material.expiry))throw Error('Invalid encrypted recovery material');
  const wallet=new Wallet(material.signerKey,p),expiry=BigInt(material.expiry);
  const entries=material.entries.map(item=>{
   const note={...item.note};
   for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum']){
    if(typeof note[key]!=='string'||!/^(0|[1-9][0-9]{0,76})$/.test(note[key]))throw Error('Invalid note');note[key]=BigInt(note[key]);
   }
   return {note,recipient:getAddress(item.recipient)};
  });
  const pins=JSON.parse((await privateFile(join(dir,'manifest.json'))).toString('utf8'));
  if(pins.chainId!==97||!Number.isSafeInteger(pins.creationBlock)||pins.creationBlock<0)throw Error('Invalid manifest');
  let snapshot=await readMatchedRound(p,q,abi,pins.launcher,pins,1);
  if(pins.creationBlock>snapshot.height)throw Error('Invalid creation block');
  const iface=new Interface(abi),event=iface.getEvent('Configured');
  const configured=await p.getLogs({address:snapshot.launcher,fromBlock:pins.creationBlock,toBlock:pins.creationBlock,topics:[event.topicHash]});
  if(configured.length!==1)throw Error('Round creation event missing');
  const log=configured[0],parsed=iface.parseLog(log),creationBlock=await p.getBlock(pins.creationBlock);
  if(!parsed||log.removed||creationBlock?.hash!==log.blockHash||parsed.args.policy!==snapshot.policy||getAddress(parsed.args.creator)!==snapshot.creator||keccak256(parsed.args.data)!==keccak256(policyData(snapshot)))throw Error('Round creation mismatch');
  const other=await q.getLogs({address:snapshot.launcher,fromBlock:pins.creationBlock,toBlock:pins.creationBlock,topics:[event.topicHash]});
  if(other.length!==1||other[0].removed||other[0].blockHash!==log.blockHash||other[0].transactionHash!==log.transactionHash||other[0].index!==log.index||other[0].data!==log.data||JSON.stringify(other[0].topics)!==JSON.stringify(log.topics))throw Error('Creation sources disagree');
  const journalPath=join(dir,'recovery-journal.json');let plans=[];
  let journal;
  try{journal=JSON.parse((await privateFile(journalPath)).toString('utf8'));}catch(error){if(error.code!=='ENOENT')throw error;journal={chainId:97,transactions:[]};}
  if(journal.transactions.some(row=>row.label!=='cancel'&&!/^recovery-(0|[1-9][0-9]*)$/.test(row.label)))throw Error('Journal does not match recovery material');
  // This fault injection is available only after the local Anvil checks above.
  let dispatchProvider=p;
  if(process.env.CONVENE_FORK_LOST_ACK==='1'){
   let lost=false;const cancelSelector=iface.getFunction('cancelExpired').selector;
   dispatchProvider={send:p.send.bind(p),estimateGas:p.estimateGas.bind(p),getTransactionCount:p.getTransactionCount.bind(p),
    getTransactionReceipt:p.getTransactionReceipt.bind(p),getBlock:p.getBlock.bind(p),getBlockNumber:p.getBlockNumber.bind(p),
    broadcastTransaction:async raw=>{const result=await p.broadcastTransaction(raw);if(!lost&&Transaction.from(raw).data.slice(0,10)!==cancelSelector){lost=true;throw Error('Synthetic lost acknowledgement');}return result;},
    waitForTransaction:async(...args)=>lost?null:p.waitForTransaction(...args)};
  }
  // Older standalone fork scenarios have no journey journal or budget. When a
  // test supplies a policy, require both journals and check each dispatch.
  const checkBudget=material.budgetPolicy===undefined?undefined:createJournalBudgetChecker({runDir:dir,journalNames:['journey-journal.json','recovery-journal.json'],identity,policy:material.budgetPolicy});
  const dispatch=new DurableDispatch({provider:dispatchProvider,identity,recipient,runDir:dir,journalPath,journal,checkBudget,confirmations:1,
   checkTransaction:(label,tx)=>{
    if(label==='cancel'){
     if(getAddress(tx.from)!==wallet.address||getAddress(tx.to)!==snapshot.launcher||BigInt(tx.value)!==0n||tx.data!==iface.encodeFunctionData('cancelExpired'))throw Error('Unexpected cancellation');
    }else validateRecoveryCall(label,tx,{launcher:snapshot.launcher,sender:wallet.address,plans});
   }});
  if(!journal.transactions.length)await dispatch.save();
  const hasCancel=journal.transactions.some(row=>row.label==='cancel');
  if(hasCancel&&snapshot.phase===4)throw Error('Round launched after cancellation was prepared');
  if(snapshot.phase<4&&!snapshot.paused&&snapshot.timestamp<snapshot.deadline){
   if(hasCancel)throw Error('Cancellation is not yet available');
   console.log(JSON.stringify({environment:'local chain-97 fork only',status:'waiting-for-deadline',broadcastToPublicChain:false}));return;
  }
  if(snapshot.phase<4||hasCancel){
   await dispatch.step('cancel',wallet,async()=>({to:snapshot.launcher,data:iface.encodeFunctionData('cancelExpired'),value:0n}));
   // The next snapshot uses one-block depth; mining is permitted only on this
   // isolated Anvil fork, never on a public Testnet RPC.
   await p.send('evm_mine',[]);snapshot=await readMatchedRound(p,q,abi,pins.launcher,pins,1);
   if(snapshot.phase!==5)throw Error('Cancellation did not finalize');
  }
  if(snapshot.phase!==4&&snapshot.phase!==5)throw Error('Round is not terminal');
  const markers=await readMatchedPaymentHistory(p,q,{launcher:snapshot.launcher,startBlock:pins.creationBlock,height:snapshot.height,hash:snapshot.hash});
  plans=planRecovery(snapshot,entries,expiry,markers);
  if(journal.transactions.some(row=>row.label!=='cancel'&&!plans.some(plan=>plan.label===row.label&&plan.params)))throw Error('Journal does not match recovery material');
  const totals={confirmed:0,observedPaid:0,notReady:0};
  for(const plan of plans){
   const recorded=journal.transactions.some(row=>row.label===plan.label);
   if(!plan.params){if(recorded)throw Error('Previously prepared recovery is no longer valid');totals.notReady++;continue;}
   if(plan.status==='observed-paid'&&!recorded){totals.observedPaid++;continue;}
   await dispatch.step(plan.label,wallet,()=>buildRecoveryCall(plan,snapshot.launcher,snapshot.timestamp));totals.confirmed++;
  }
  console.log(JSON.stringify({environment:'local chain-97 fork only',...totals,comparisonSources:'two clients of the same fork; not independent',broadcastToPublicChain:false}));
 }finally{p.destroy();q.destroy();await release();}
}
main().catch(()=>{console.error('Recovery stopped. Preserve the private directory and reconcile its journal and the chain before retrying.');process.exitCode=1;});
