import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Wallet,Transaction,keccak256} from 'ethers';
import {roundInterface} from '../src/relay.js';
import {prepareRelayRequest,relayOrigin,submitRelay,relayStatus,observeRelayTransaction} from '../src/relay-client.js';
import {Relay} from '../../../services/relay/src/relay.js';
import {createRelayServer} from '../../../services/relay/src/http.js';
const launcher='0xF2d56940EAf6D7B643a213c5c175DE44c1B0f4B4';
const proof='0x'+readFileSync('contracts/fixtures/launch0.proof').toString('hex');
const inputs=readFileSync('contracts/fixtures/launch0.pub').toString('hex').match(/.{64}/g).map(x=>'0x'+x);
const tx={chainId:97,to:launcher,data:roundInterface.encodeFunctionData('redeem',[{inputs,proof}]),value:0n};
const now=Math.floor(Date.now()/1000), blockHash='0x'+'aa'.repeat(32);
const response=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{'content-type':'application/json'}});

test('client signs only a canonical proof transaction and requires a specific HTTPS origin',async()=>{
 const request=await prepareRelayRequest(tx,now+120,now);
 assert.deepEqual(Object.keys(request).sort(),['data','expires','id','launcher','signature','signer']);
 assert.equal(request.launcher,launcher);assert.equal(request.data,tx.data);
 assert.equal(relayOrigin('https://relay.example/'),'https://relay.example');
 for(const invalid of ['http://relay.example','https://relay.example/path','https://user:pass@relay.example','https://relay.example/?query=1'])assert.throws(()=>relayOrigin(invalid));
 await assert.rejects(prepareRelayRequest({...tx,chainId:56},now+120,now));
 await assert.rejects(prepareRelayRequest({...tx,value:1n},now+120,now));
 await assert.rejects(prepareRelayRequest({...tx,data:tx.data+'00'},now+120,now));
 await assert.rejects(prepareRelayRequest(tx,now+301,now));
});

test('synthetic client and relay exchange only the proof transaction and reconcile status',async()=>{
 const allow={[launcher]:{policy:inputs[0],codeHash:keccak256('0x1111')}};
 let dispatched,called=0;
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1'}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>0,broadcastTransaction:async raw=>{dispatched=Transaction.from(raw).hash;return {hash:dispatched};},getTransactionReceipt:async()=>null,getTransaction:async()=>({hash:dispatched})};
 const relay=new Relay(':memory:',provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 const request=await prepareRelayRequest(tx,now+120,now);
 const fetcher=async(url,opts)=>{
  called++;assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');
  if(url.endsWith('/v1/relay')){
   assert.equal(opts.method,'POST');assert.equal(url,'https://relay.example/v1/relay');const body=JSON.parse(opts.body);
   assert.deepEqual(Object.keys(body).sort(),['data','expires','id','launcher','signature','signer']);
   const result=await relay.submit(body);return response(result,result.status);
  }
  assert.equal(opts.method,'POST');assert.equal(url,'https://relay.example/v1/status');assert.deepEqual(JSON.parse(opts.body),{id:request.id});const result=await relay.status(request.id);return response(result,result.status);
 };
 try{
  const operation=await submitRelay('https://relay.example',request,fetcher);
  assert.equal(operation.tx,dispatched);assert.equal(operation.state,'pending');
  assert.equal(await relayStatus('https://relay.example',operation,fetcher),'pending');assert.equal(called,2);
  assert.equal(JSON.stringify(relay.lookup(request.id)).includes(request.data),false);
 }finally{relay.close();}
});

test('untrusted relay replies cannot change the operation or assert chain confirmation',async()=>{
 const request=await prepareRelayRequest(tx,now+120,now),transaction='0x'+'12'.repeat(32);
 await assert.rejects(submitRelay('https://relay.example',request,async()=>response({status:202,id:'0x'+'34'.repeat(32),tx:transaction,state:'confirmed'},202)));
 await assert.rejects(submitRelay('https://relay.example',request,async()=>response({status:202,id:request.id,tx:transaction,state:'unknown',padding:'x'.repeat(5000)},202)));
 const op={id:request.id,tx:transaction};
 await assert.rejects(relayStatus('https://relay.example',op,async()=>response({status:200,tx:'0x'+'56'.repeat(32),state:'confirmed'})));
 let receipt=null,head='0x20',canonical=blockHash,network='0x61',chainTx=null;
 const rpc={send:async(method)=>({eth_chainId:network,eth_getTransactionReceipt:receipt,eth_blockNumber:head,eth_getBlockByNumber:{number:'0x20',hash:canonical},eth_getTransactionByHash:chainTx}[method])};
 assert.equal((await observeRelayTransaction(rpc,transaction,tx)).state,'pending');
 receipt={transactionHash:transaction,blockNumber:'0x20',blockHash,status:'0x1'};
 chainTx={hash:transaction,to:tx.to,input:tx.data,value:'0x0',blockHash,blockNumber:'0x20',chainId:'0x61'};
 assert.equal((await observeRelayTransaction(rpc,transaction,tx)).state,'pending');
 head='0x2b';assert.equal((await observeRelayTransaction(rpc,transaction,tx)).state,'confirmed');
 chainTx.input='0x';await assert.rejects(observeRelayTransaction(rpc,transaction,tx));chainTx.input=tx.data;
 chainTx.to='0x0000000000000000000000000000000000000001';await assert.rejects(observeRelayTransaction(rpc,transaction,tx));chainTx.to=tx.to;
 chainTx.value='0x1';await assert.rejects(observeRelayTransaction(rpc,transaction,tx));chainTx.value='0x0';
 chainTx.chainId='0x38';await assert.rejects(observeRelayTransaction(rpc,transaction,tx));chainTx.chainId='0x61';
 canonical='0x'+'bb'.repeat(32);assert.equal((await observeRelayTransaction(rpc,transaction,tx)).state,'orphaned');
 canonical=blockHash;receipt.status='0x0';assert.equal((await observeRelayTransaction(rpc,transaction,tx)).state,'reverted');
 head='0x20000000000030';await assert.rejects(observeRelayTransaction(rpc,transaction,tx));
 network='0x38';await assert.rejects(observeRelayTransaction(rpc,transaction,tx));
});

test('replacement relay request preserves both proof statements',async()=>{
 const fixture=name=>({proof:'0x'+readFileSync('contracts/fixtures/'+name+'.proof').toString('hex'),inputs:readFileSync('contracts/fixtures/'+name+'.pub').toString('hex').match(/.{64}/g).map(x=>'0x'+x)});
 const data=roundInterface.encodeFunctionData('substitute',[fixture('replace'),fixture('consent')]);
 const request=await prepareRelayRequest({...tx,data},now+120,now);
 assert.equal(request.data,data);const decoded=roundInterface.parseTransaction({data:request.data});
 assert.equal(decoded.name,'substitute');assert.equal(decoded.args.length,2);
});


test('proof client and HTTP relay interoperate without a public transaction',async()=>{
 const allow={[launcher]:{policy:inputs[0],codeHash:keccak256('0x1111')}};let hash;
 const provider={send:async method=>({eth_chainId:'0x61',eth_gasPrice:'0x1'}[method]),getCode:async()=>'0x1111',estimateGas:async()=>3000000n,getTransactionCount:async()=>0,broadcastTransaction:async raw=>{hash=Transaction.from(raw).hash;return {hash};},getTransactionReceipt:async()=>null,getTransaction:async()=>({hash})};
 const relay=new Relay(':memory:',provider,Wallet.createRandom(),allow,{gasPriceCap:2n});
 const server=createRelayServer(relay,{allowedOrigin:'https://convene.test'});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const local='http://127.0.0.1:'+server.address().port;
 const transport=(url,opts)=>fetch(local+new URL(url).pathname,{...opts,headers:{...opts.headers,origin:'https://convene.test'}});
 try{
  const envelope=await prepareRelayRequest(tx,now+120,now),operation=await submitRelay('https://relay.example',envelope,transport);
  assert.equal(operation.tx,hash);assert.equal(await relayStatus('https://relay.example',operation,transport),'pending');
 }finally{await new Promise(resolve=>server.close(resolve));relay.close();}
});
