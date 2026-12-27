// Synthetic integration test. Only uses an Anvil fork and ephemeral local keys.
// Do not point this at a public RPC or use these actors for a real journey.
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet} from 'ethers';
import {DurableDispatch,acquireRunLock} from '../ops/lib/durable-dispatch.js';

const url=process.env.CONVENE_ANVIL_RPC;
if(!url || !/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(url))throw Error('Expected a local Anvil RPC');
const p=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1});p.pollingInterval=300;
const dir=await mkdtemp(join(tmpdir(),'convene-dispatch-fork-'));let release;
try{
 const info=await p.send('anvil_nodeInfo',[]);
 if(await p.send('eth_chainId',[])!=='0x61'||Number(info?.environment?.chainId)!==97||!info?.forkConfig?.forkUrl)throw Error('Expected chain-97 Anvil fork');
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),sender=Wallet.createRandom().connect(p),destination=Wallet.createRandom().address;
 await p.send('anvil_setBalance',[sender.address,'0xde0b6b3a7640000']);
 const before=await p.send('evm_snapshot',[]);
 release=await acquireRunLock(join(dir,'run.lock'));
 const journal={chainId:97,transactions:[]};
 // Simulate a process losing the acknowledgement after the node accepted the
 // exact transaction. The persisted prepared entry must be usable on restart.
 const interruptedProvider={send:p.send.bind(p),estimateGas:p.estimateGas.bind(p),getTransactionCount:p.getTransactionCount.bind(p),
  broadcastTransaction:async raw=>{await p.broadcastTransaction(raw);throw Error('Synthetic lost acknowledgement');},
  waitForTransaction:async()=>null};
 const options={provider:p,identity,recipient,runDir:dir,journalPath:join(dir,'journal.json'),confirmations:1,
  checkTransaction:(label,tx)=>{if(label!=='synthetic transfer'||tx.from!==sender.address||tx.to!==destination||tx.data!=='0x'||tx.value!==1n)throw Error('Unexpected transaction');}};
 const d=new DurableDispatch({...options,provider:interruptedProvider,journal});
 let interrupted=false;
 try{await d.step('synthetic transfer',sender,async()=>({to:destination,value:1n}));}catch(error){if(!/not confirmed successfully/.test(error.message))throw error;interrupted=true;}
 if(!interrupted)throw Error('Simulated interruption failed');
 const restartedJournal=JSON.parse(await readFile(options.journalPath,'utf8'));
 if(restartedJournal.transactions[0]?.state!=='prepared')throw Error('Missing prepared entry');
 const restarted=new DurableDispatch({...options,journal:restartedJournal});
 const resumed=await restarted.step('synthetic transfer',sender,async()=>{throw Error('Unexpected rebuild');});
 const receipt=resumed;
 if(receipt.hash!==journal.transactions[0].hash||await p.getBalance(destination)!==1n||restartedJournal.transactions[0].state!=='confirmed')throw Error('Fork transaction mismatch');
 if(!await p.send('evm_revert',[before]))throw Error('Fork rollback failed');
 let blocked=false;
 try{await restarted.step('after rollback',sender,async()=>{throw Error('Must not construct a transaction');});}catch(error){if(!/Previously finalized transaction changed/.test(error.message))throw error;blocked=true;}
 if(!blocked)throw Error('Orphaned receipt did not block signing');
 console.log(JSON.stringify({chainId:97,environment:'local Anvil fork; ephemeral synthetic balances and keys',forkBlock:info.forkConfig.forkBlockNumber,transaction:receipt.hash,block:receipt.blockNumber,status:receipt.status,simulatedLostAcknowledgement:true,reloadedJournal:true,resumedWithoutRebuild:true,orphanedReceiptBlocked:true},null,2));
}finally{if(release)await release();p.destroy();await rm(dir,{recursive:true,force:true});}
