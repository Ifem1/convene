import {Interface,getAddress} from 'ethers';
import {F} from './notes.js';

const iface=new Interface(['event Paid(uint256 marker,address asset,address recipient,uint256 amount)']);
const paid=iface.getEvent('Paid');

// Fetch every public payment event in the requested round range. No note,
// commitment, recipient or marker is ever supplied as an RPC filter. An RPC
// can omit logs, so absence is not proof that a marker is unspent.
export async function readPaymentEvents(provider,{launcher,height,hash,startBlock},range=1000){
 if(!provider||!Number.isSafeInteger(startBlock)||startBlock<0||!Number.isSafeInteger(height)||height<startBlock||
    !Number.isSafeInteger(range)||range<1||range>2000||!/^0x[0-9a-fA-F]{64}$/.test(hash))throw Error('Invalid payment history range');
 const address=getAddress(launcher),seen=new Set(),events=[],blocks=new Map();
 if(await provider.send('eth_chainId',[])!=='0x61')throw Error('Expected chain 97');
 const check=async()=>{const block=await provider.getBlock(height);if(!block||block.hash!==hash||await provider.send('eth_chainId',[])!=='0x61')throw Error('Payment history snapshot changed');};
 await check();
 for(let fromBlock=startBlock;fromBlock<=height;fromBlock+=range){
  const toBlock=Math.min(height,fromBlock+range-1);
  const logs=await provider.getLogs({address,fromBlock,toBlock,topics:[paid.topicHash]});
  if(!Array.isArray(logs))throw Error('Invalid payment logs');
  for(const log of logs){
   if(!log||getAddress(log.address)!==address||log.removed||!Number.isSafeInteger(log.blockNumber)||log.blockNumber<fromBlock||log.blockNumber>toBlock||
      !Number.isSafeInteger(log.index)||log.index<0||!/^0x[0-9a-fA-F]{64}$/.test(log.blockHash)||!/^0x[0-9a-fA-F]{64}$/.test(log.transactionHash)||
      !Array.isArray(log.topics)||log.topics.length!==1||log.topics[0].toLowerCase()!==paid.topicHash.toLowerCase())throw Error('Invalid payment log');
   const id=log.blockHash.toLowerCase()+':'+log.index;if(seen.has(id))throw Error('Duplicate payment log');seen.add(id);
   const event=iface.parseLog({topics:log.topics,data:log.data});
   if(!event||event.args.marker<=0n||event.args.marker>=F||event.args.amount<=0n||getAddress(event.args.recipient)==='0x0000000000000000000000000000000000000000')throw Error('Invalid payment event');
   const previous=blocks.get(log.blockNumber);if(previous&&previous!==log.blockHash)throw Error('Conflicting payment blocks');
   blocks.set(log.blockNumber,log.blockHash);
   events.push({blockNumber:log.blockNumber,blockHash:log.blockHash.toLowerCase(),transactionHash:log.transactionHash.toLowerCase(),index:log.index,
    marker:event.args.marker,asset:getAddress(event.args.asset),recipient:getAddress(event.args.recipient),amount:event.args.amount});
  }
 }
 for(const [number,blockHash] of blocks){const block=await provider.getBlock(number);if(!block||block.hash!==blockHash)throw Error('Payment block changed');}
 await check();
 return events.sort((a,b)=>a.blockNumber-b.blockNumber||a.index-b.index);
}

export async function readPaymentHistory(provider,snapshot,range=1000){
 return new Set((await readPaymentEvents(provider,snapshot,range)).map(event=>event.marker));
}

// Two matching sources reduce some reorg and omission risks, but they may be
// operated together or omit the same event. Absence still does not prove an
// entitlement is unspent; the contract remains authoritative.
export async function readMatchedPaymentHistory(primary,secondary,snapshot,range=1000){
 if(!secondary||secondary===primary)throw Error('A second payment source is required');
 const [a,b]=await Promise.all([readPaymentEvents(primary,snapshot,range),readPaymentEvents(secondary,snapshot,range)]);
 const encode=events=>JSON.stringify(events,(_,value)=>typeof value==='bigint'?String(value):value);
 if(encode(a)!==encode(b))throw Error('Payment sources disagree');
 return new Set(a.map(event=>event.marker));
}
