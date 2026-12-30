import test from 'node:test';
import assert from 'node:assert/strict';
import {Interface} from 'ethers';
import {readPaymentHistory,readMatchedPaymentHistory} from '../src/payment-history.js';

const launcher='0x0000000000000000000000000000000000000011',recipient='0x0000000000000000000000000000000000000022',zero='0x0000000000000000000000000000000000000000';
const iface=new Interface(['event Paid(uint256 marker,address asset,address recipient,uint256 amount)']),event=iface.getEvent('Paid');
const blockHash=n=>'0x'+n.toString(16).padStart(64,'0');
function payment(blockNumber,index,marker){const encoded=iface.encodeEventLog(event,[marker,zero,recipient,1]);return {address:launcher,blockNumber,blockHash:blockHash(blockNumber),transactionHash:blockHash(100+index),index,removed:false,...encoded};}
function source(logs){let changed=false,chain='0x61';const queries=[];return {queries,change:()=>changed=true,wrongChain:()=>chain='0x38',
 send:async()=>chain,getBlock:async n=>({hash:changed&&n===10?blockHash(99):blockHash(n)}),
 getLogs:async filter=>{queries.push(filter);return logs.filter(log=>log.blockNumber>=filter.fromBlock&&log.blockNumber<=filter.toBlock);}};}
const args={launcher,startBlock:4,height:10,hash:blockHash(10)};
test('whole-round payment events are collected without a note or marker filter',async()=>{
 const p=source([payment(4,0,7n),payment(9,1,8n)]),markers=await readPaymentHistory(p,args,3);
 assert.deepEqual([...markers],[7n,8n]);assert.deepEqual(p.queries.map(x=>[x.fromBlock,x.toBlock]),[[4,6],[7,9],[10,10]]);
 for(const q of p.queries){assert.deepEqual(Object.keys(q).sort(),['address','fromBlock','toBlock','topics']);assert.deepEqual(q.topics,[event.topicHash]);}
});
test('two sources must agree on complete payment events, not just markers',async()=>{
 const log=payment(4,0,7n),same=source([{...log}]);
 assert.deepEqual([...await readMatchedPaymentHistory(source([log]),same,args)],[7n]);
 await assert.rejects(readMatchedPaymentHistory(source([log]),source([]),args),/sources disagree/);
 const changed=iface.encodeEventLog(event,[7n,zero,recipient,2]);
 await assert.rejects(readMatchedPaymentHistory(source([log]),source([{...log,...changed}]),args),/sources disagree/);
 const one=source([log]);await assert.rejects(readMatchedPaymentHistory(one,one,args),/second payment source/);
});
test('payment history rejects duplicates, wrong address, orphaned blocks and invalid inputs',async()=>{
 const log=payment(4,0,7n);
 await assert.rejects(readPaymentHistory(source([log,log]),args),/Duplicate payment log/);
 await assert.rejects(readPaymentHistory(source([{...log,address:recipient}]),args),/Invalid payment log/);
 const p=source([log]);p.change();await assert.rejects(readPaymentHistory(p,args),/snapshot changed/);
 const q=source([]);q.wrongChain();await assert.rejects(readPaymentHistory(q,args),/chain 97/);
 await assert.rejects(readPaymentHistory(source([]),{...args,startBlock:11}),/Invalid payment history range/);
 await assert.rejects(readPaymentHistory(source([payment(4,0,0n)]),args),/Invalid payment event/);
 const orphan={...log,blockHash:blockHash(77)};
 await assert.rejects(readPaymentHistory(source([orphan]),args),/Payment block changed/);
 const during=source([log]),fetch=during.getLogs;during.getLogs=async filter=>{const result=await fetch(filter);during.change();return result;};
 await assert.rejects(readPaymentHistory(during,args),/snapshot changed/);
});
