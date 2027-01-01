import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Wallet,Transaction} from 'ethers';
import {createGuardedRpcServer} from '../lib/guarded-rpc-server.js';

test('local RPC guard rejects unjournaled, wrong-chain and batched writes before forwarding',async()=>{
 const wallet=Wallet.createRandom(),to='0x0000000000000000000000000000000000000022';
 const sign=chainId=>wallet.signTransaction({chainId,type:0,nonce:0,to,value:1n,data:'0x12345678',gasLimit:50000n,gasPrice:10n});
 const raw=await sign(97),wrong=await sign(56),hash=Transaction.from(raw).hash;
 const policy={chainId:97,senders:[wallet.address],gasLimitCap:'100000',gasPriceCapWei:'100',minimumBalanceWei:'1000',rules:[{to,selectors:['0x12345678'],allowEmptyData:false,maxValueWei:'10'}]};
 let journal={chainId:97,transactions:[{hash,state:'prepared'}]},chainOk=true,nonceOk=true,forwarded=0,balance=1000000n;
 const server=createGuardedRpcServer({verifyChain:async()=>chainOk,loadState:async()=>({journal,policy}),checkBalance:async()=>balance,checkNonce:async()=>nonceOk,forward:async body=>{forwarded++;return {jsonrpc:'2.0',id:body.id,result:'accepted'};}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const url=`http://127.0.0.1:${server.address().port}/`;
 const request=async body=>(await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
 const rpc=(method,params=[])=>({jsonrpc:'2.0',id:7,method,params});
 try{
  assert.equal((await request(rpc('eth_chainId'))).result,'accepted');assert.equal(forwarded,1);
  assert((await request(rpc('eth_sendTransaction',[{}]))).error);assert.equal(forwarded,1);
  assert((await request([rpc('eth_chainId'),rpc('eth_sendRawTransaction',[raw])])).error);assert.equal(forwarded,1);
  assert((await request(rpc('eth_sendRawTransaction',[wrong]))).error);assert.equal(forwarded,1);
  chainOk=false;assert((await request(rpc('eth_sendRawTransaction',[raw]))).error);assert.equal(forwarded,1);chainOk=true;
  balance=501000n;assert((await request(rpc('eth_sendRawTransaction',[raw]))).error);assert.equal(forwarded,1);balance=1000000n;
  journal={chainId:97,transactions:[]};assert((await request(rpc('eth_sendRawTransaction',[raw]))).error);assert.equal(forwarded,1);
  journal={chainId:97,transactions:[{hash,state:'prepared'}]};
  nonceOk=false;assert((await request(rpc('eth_sendRawTransaction',[raw]))).error);assert.equal(forwarded,1);nonceOk=true;
  assert.equal((await request(rpc('eth_sendRawTransaction',[raw]))).result,'accepted');assert.equal(forwarded,2);
  const oversized=await fetch(url,{method:'POST',body:'x'.repeat(2_000_001)});assert.equal(oversized.status,413);assert.equal(forwarded,2);
 }finally{server.close();await once(server,'close');}
});
