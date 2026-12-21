import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {getBytes} from 'ethers';
import {h} from '../packages/sdk/src/notes.js';
import {proveLocal} from '../packages/sdk/src/local-prover.js';
import fields from '../circuits/protocol/public-inputs.json' with {type:'json'};

function words(id){
  return readFileSync('contracts/fixtures/'+id+'.pub').toString('hex').match(/.{64}/g).map(x=>BigInt('0x'+x));
}
const a=words('d0-0');
const trials=[];
for(const [threshold,expected] of [[1,true],[2,true],[3,false]]){
  const salt=BigInt(500+threshold);
  const condition=h(6,h(a[3],0,salt),h(7,threshold*4096,0));
  const params={chain:97,launcher:a[1],version:1,policy:a[3],frozen:a[4],pass:0,mask_hash:a[6],counts:a.slice(7,11),
    total_quote:a[11],slot:0,revision:a[13],condition,result:expected,thresholds:[threshold,0,0,0],minimum:0,salt};
  const start=performance.now(),r=await proveLocal('decision',params);
  const publicWords=r.inputs.map(BigInt);
  const expectedWords=[...a.slice(0,14),condition,BigInt(expected)];
  assert.deepEqual(publicWords,expectedWords);
  trials.push({threshold,result:expected,proofBytes:getBytes(r.proof).length,words:publicWords.length,ms:performance.now()-start});
}
assert.equal(new Set(trials.map(t=>t.proofBytes)).size,1);
const buckets={};
for(let i=0;i<9;i++){
 const pub=words('launch'+i);
 assert.equal(pub.length,fields.redeem.length);
 const group=[pub[3]?'allocation':'refund',pub[4]?'legacy':'native',pub[6].toString()].join('/');
 buckets[group]=(buckets[group]??0)+1;
 assert.equal(pub[2],words('cancel'+i)[2]);
}
assert.deepEqual(Object.values(buckets),[5,3,1]);
console.log(JSON.stringify({scope:'Isolated synthetic comparison statements. The frozen field is a fixed test input. These are not submitted to a round.',
 trials,observedPublicFields:fields.decision,conditionedClassCounts:buckets,
 limitations:'Class counts are upper bounds ignoring timing. The synthetic generator knows every mapping. No independent parties or timing privacy are inferred.'},null,2));
