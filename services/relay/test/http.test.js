import test from 'node:test';
import assert from 'node:assert/strict';
import {createRelayServer} from '../src/http.js';

test('relay HTTP boundary limits request size, rejects extras through validation and avoids caching',async()=>{
  const relay={submit:async x=>({status:Object.keys(x).join() === 'allowed'?202:422}),status:async()=>({status:404})};
  const server=createRelayServer(relay,{maxBytes:128,allowedOrigin:'https://convene.test'});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  try{
    const health=await fetch(base+'/health');assert.equal(health.status,200);assert.equal(health.headers.get('cache-control'),'no-store');
    assert.equal((await fetch(base+'/v1/relay',{method:'POST',headers:{'content-type':'application/json'},body:'{"allowed":true}'})).status,202);
    assert.equal((await fetch(base+'/v1/relay',{method:'POST',headers:{'content-type':'application/json'},body:'{"extra":true}'})).status,422);
    assert.equal((await fetch(base+'/v1/relay',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({x:'x'.repeat(200)})})).status,413);
    assert.equal((await fetch(base+'/v1/relay?secret=x',{method:'POST'})).status,404);
    const id='0x'+'ab'.repeat(32);
    assert.equal((await fetch(base+'/v1/operations/'+id)).status,404);
    assert.equal((await fetch(base+'/v1/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id})})).status,404);
    assert.equal((await fetch(base+'/v1/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,extra:1})})).status,422);
    assert.equal((await fetch(base+'/v1/status',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:'bad'})})).status,422);
    assert.equal((await fetch(base+'/health',{headers:{origin:'https://other.test'}})).status,403);
    const preflight=await fetch(base+'/v1/relay',{method:'OPTIONS',headers:{origin:'https://convene.test','access-control-request-method':'POST','access-control-request-headers':'content-type'}});
    assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),'https://convene.test');
    assert.equal((await fetch(base+'/v1/status',{method:'OPTIONS',headers:{origin:'https://convene.test','access-control-request-method':'POST','access-control-request-headers':'content-type'}})).status,204);
    assert.equal((await fetch(base+'/v1/relay',{method:'OPTIONS',headers:{origin:'https://convene.test','access-control-request-method':'POST','access-control-request-headers':'authorization'}})).status,403);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
