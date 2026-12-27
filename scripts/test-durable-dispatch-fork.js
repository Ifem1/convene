// Synthetic integration test. Only uses an Anvil fork and ephemeral local keys.
// Do not point this at a public RPC or use these actors for a real journey.
import {mkdtemp,rm} from 'node:fs/promises';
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
 release=await acquireRunLock(join(dir,'run.lock'));
 const journal={chainId:97,transactions:[]};
 const d=new DurableDispatch({provider:p,identity,recipient,runDir:dir,journalPath:join(dir,'journal.json'),journal,confirmations:1,
  checkTransaction:(label,tx)=>{if(label!=='synthetic transfer'||tx.from!==sender.address||tx.to!==destination||tx.data!=='0x'||tx.value!==1n)throw Error('Unexpected transaction');}});
 const receipt=await d.step('synthetic transfer',sender,async()=>({to:destination,value:1n}));
 const resumed=await d.step('synthetic transfer',sender,async()=>{throw Error('Unexpected rebuild');});
 if(receipt.hash!==resumed.hash||await p.getBalance(destination)!==1n||journal.transactions[0].state!=='confirmed')throw Error('Fork transaction mismatch');
 console.log(JSON.stringify({chainId:97,environment:'local Anvil fork; ephemeral synthetic balances and keys',forkBlock:info.forkConfig.forkBlockNumber,transaction:receipt.hash,block:receipt.blockNumber,status:receipt.status,resumedWithoutRebuild:true},null,2));
}finally{if(release)await release();p.destroy();await rm(dir,{recursive:true,force:true});}
