// Isolated fork test: encrypted intent, signed-transaction journal, lost ACK,
// restart and rollback. Synthetic wallets only; no public RPC writes.
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet} from 'ethers';
import {DurableDispatch,acquireRunLock} from '../ops/lib/durable-dispatch.js';
import {IntentStore} from '../ops/lib/intent-store.js';
import {createJournalBudgetChecker} from '../ops/lib/transaction-budget.js';
import {createJournalHistoryChecker} from '../ops/lib/journal-history.js';

const url=process.env.CONVENE_ANVIL_RPC;
if(!url||!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(url))throw Error('Expected local Anvil RPC');
const p=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1}),q=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1});p.pollingInterval=300;
const root=resolve('.scratch');await mkdir(root,{recursive:true,mode:0o700});const dir=await mkdtemp(join(root,'intent-fork-'));let release;
try{
 const info=await p.send('anvil_nodeInfo',[]);
 if(await p.send('eth_chainId',[])!=='0x61'||Number(info?.environment?.chainId)!==97||!info?.forkConfig?.forkUrl)throw Error('Expected chain-97 fork');
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),sender=Wallet.createRandom().connect(p),destination=Wallet.createRandom().address;
 await p.send('anvil_setBalance',[sender.address,'0xde0b6b3a7640000']);const before=await p.send('evm_snapshot',[]);
 release=await acquireRunLock(join(dir,'run.lock'));
 const authorize=(label,tx)=>{if(label!=='synthetic-transfer'||tx.chainId!==97||tx.from!==sender.address||tx.to!==destination||tx.data!=='0x'||tx.value!=='1')throw Error('Unexpected intent');};
 const store=new IntentStore({dir,identity,recipient,validate:authorize});
 const intent=await store.getOrCreate('synthetic-transfer',async()=>({chainId:97,from:sender.address,to:destination,data:'0x',value:'1'}));
 const journal={chainId:97,transactions:[]},interruptedProvider={send:p.send.bind(p),estimateGas:p.estimateGas.bind(p),getTransactionCount:p.getTransactionCount.bind(p),
  broadcastTransaction:async raw=>{await p.broadcastTransaction(raw);throw Error('Synthetic lost acknowledgement');},waitForTransaction:async()=>null};
 const journalPath=join(dir,'journey-journal.json');await writeFile(journalPath,JSON.stringify(journal),{mode:0o600,flag:'wx'});
 await writeFile(join(dir,'recovery-journal.json'),JSON.stringify(journal),{mode:0o600,flag:'wx'});
 const budget={chainId:97,totalMaximumCostWei:'10000000000000000',senders:[{address:sender.address,maximumCostWei:'10000000000000000'}]};
 const checkBudget=createJournalBudgetChecker({runDir:dir,journalNames:['journey-journal.json','recovery-journal.json'],identity,policy:budget});
 const checkHistory=createJournalHistoryChecker({providers:[p,q],runDir:dir,confirmations:1});
 const options={provider:p,identity,recipient,runDir:dir,journalPath,confirmations:1,checkBudget,checkHistory};
 const initial=new DurableDispatch({...options,provider:interruptedProvider,journal,checkTransaction:(label,tx)=>store.validateDispatch(label,tx)});
 let interrupted=false;
 try{await initial.step('synthetic-transfer',sender,async()=>({to:intent.to,data:intent.data,value:BigInt(intent.value)}));}catch(error){if(!/not confirmed successfully/.test(error.message))throw error;interrupted=true;}
 if(!interrupted)throw Error('Fault injection failed');
 const restartedStore=new IntentStore({dir,identity,recipient,validate:authorize}),restored=await restartedStore.getOrCreate('synthetic-transfer',async()=>{throw Error('Unexpected intent rebuild');});
 const restartedJournal=JSON.parse(await readFile(options.journalPath,'utf8'));
 if(restartedJournal.transactions[0]?.state!=='prepared')throw Error('Missing prepared entry');
 const restarted=new DurableDispatch({...options,journal:restartedJournal,checkTransaction:(label,tx)=>restartedStore.validateDispatch(label,tx)});
 const receipt=await restarted.step('synthetic-transfer',sender,async()=>{throw Error('Unexpected transaction rebuild');});
 if(receipt.hash!==journal.transactions[0].hash||restored.value!=='1'||await p.getBalance(destination)!==1n)throw Error('Fork transaction mismatch');
 const excessive=await sender.signTransaction({chainId:97,type:0,nonce:1,to:destination,value:10000000000000000n,gasLimit:21000n,gasPrice:1n});
 let capped=false;try{await checkBudget(excessive);}catch(error){if(!/budget exceeded/.test(error.message))throw error;capped=true;}
 if(!capped)throw Error('Over-budget transaction was not rejected');
 if(!await p.send('evm_revert',[before]))throw Error('Rollback failed');
 let historyBlocked=false;try{await checkHistory();}catch(error){if(!/History receipt changed|Unconfirmed history entry/.test(error.message))throw error;historyBlocked=true;}
 if(!historyBlocked)throw Error('Cross-journal history did not reject an orphan');
 let blocked=false;try{await restarted.step('another',sender,async()=>{throw Error('Must not build');});}catch(error){if(!/Previously finalized transaction changed/.test(error.message))throw error;blocked=true;}
 if(!blocked)throw Error('Orphaned receipt did not block signing');
 console.log(JSON.stringify({chainId:97,environment:'local Anvil fork; synthetic balances and keys',forkBlock:info.forkConfig.forkBlockNumber,
  encryptedIntentRestored:true,simulatedLostAcknowledgement:true,signedTransactionRestored:true,budgetAppliedAcrossJournals:true,historyCheckedAcrossJournals:true,historyRejectedOrphan:true,historySources:'two clients of the same fork; not independent',overBudgetRejected:true,orphanedReceiptBlocked:true,broadcastToPublicChain:false},null,2));
}finally{if(release)await release();p.destroy();q.destroy();await rm(dir,{recursive:true,force:true});}
