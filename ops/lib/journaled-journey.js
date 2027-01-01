// Experimental transaction coordinator for synthetic journeys. The caller
// must authenticate the chain, deployment, immutable policy, all destinations,
// values and proof statements in `authorize`. This module cannot authorize a
// launch or guarantee independent recovery on its own.
import {getAddress} from 'ethers';
import {DurableDispatch} from './durable-dispatch.js';
import {IntentStore} from './intent-store.js';

export class JournaledJourney{
 constructor({provider,identity,recipient,runDir,journalPath,journal,authorize,confirmations=2,gasPriceCap,gasLimitCap,checkBudget,checkHistory}){
  if(typeof authorize!=='function')throw Error('Missing journey authorization');
  this.journal=journal;this.busy=false;
  this.intents=new IntentStore({dir:runDir,identity,recipient,validate:authorize});
  const options={provider,identity,recipient,runDir,journalPath,journal,confirmations,
   checkTransaction:(label,tx)=>this.intents.validateDispatch(label,tx)};
  if(gasPriceCap!==undefined)options.gasPriceCap=gasPriceCap;
  if(gasLimitCap!==undefined)options.gasLimitCap=gasLimitCap;
  if(checkBudget!==undefined)options.checkBudget=checkBudget;
  if(checkHistory!==undefined)options.checkHistory=checkHistory;
  this.dispatch=new DurableDispatch(options);
 }
 async step(label,wallet,build){
  if(this.busy)throw Error('Another journey step is active');this.busy=true;
  try{
   if(await this.dispatch.provider.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
   const current=this.journal.transactions.find(x=>x.label===label);
   if(!current){
    if(this.journal.transactions.some(x=>x.state==='prepared'))throw Error('A previously prepared transaction is unresolved');
    if(this.journal.transactions.some(x=>x.state==='reverted'))throw Error('A reverted transaction requires manual recovery');
    for(const prior of this.journal.transactions){if(prior.state!=='confirmed')throw Error('Invalid journal entry');await this.dispatch.checkFinalized(prior);}
   }
   const from=getAddress(await wallet.getAddress());
   const intent=await this.intents.getOrCreate(label,async()=>{
    const tx=await build();if(!tx)throw Error('Missing transaction intent');
    return {chainId:97,from,to:getAddress(tx.to),data:(tx.data??'0x').toLowerCase(),value:String(BigInt(tx.value??0))};
   });
   if(intent.from!==from)throw Error('Intent signer mismatch');
   return await this.dispatch.step(label,wallet,async()=>({to:intent.to,data:intent.data,value:BigInt(intent.value)}));
  }finally{this.busy=false;}
 }
}
