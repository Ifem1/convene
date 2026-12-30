import test from 'node:test';import assert from 'node:assert/strict';import {keccak256,toUtf8Bytes} from 'ethers';import {F} from '../src/notes.js';import {disclosureReceipt,inspectDisclosure} from '../src/disclosure.js';
test('disclosure exports only scoped public fields and rejects modified scope',()=>{
 const launcher='0x0000000000000000000000000000000000000001',audience='0x0000000000000000000000000000000000000002',purpose='Verify eligibility',challenge='0x'+'01'.repeat(32),expiry=100n;
 const params={policy:5n,tree:6n,branch:1,bucket:0,audience:2n,purpose:BigInt(keccak256(toUtf8Bytes(purpose)))%F,challenge:BigInt(challenge)%F,expiry,owner_key:987654321n,terminal:123456789n,path:[1,2,3,4],index:3};
 const names=['policy','tree','branch','bucket','audience','purpose','challenge','expiry'];const result={proof:new Uint8Array(7232),publicInputs:names.map(k=>'0x'+BigInt(params[k]).toString(16).padStart(64,'0'))};
 const scope={launcher,audience,purpose,challenge,expiry},receipt=disclosureReceipt(params,result,scope),manifest={chainId:97,launcher,policy:'5'};
 assert.equal(inspectDisclosure(receipt,manifest,99n).root,6n);assert(!JSON.stringify(receipt).includes('987654321'));assert(!JSON.stringify(receipt).includes('123456789'));
 for(const changed of [{purpose:'Other'}, {challenge:'0x'+'02'.repeat(32)}, {audience:launcher}, {expiry:'101'}, {extra:'secret'}])assert.throws(()=>inspectDisclosure({...receipt,...changed},manifest,99n));
 assert.throws(()=>inspectDisclosure(receipt,manifest,100n));
});

test('disclosure requests bind the audience, purpose, challenge, launch and bounded expiry',async()=>{
 const {disclosureRequest,matchDisclosureRequest}=await import('../src/disclosure.js');
 const launcher='0x0000000000000000000000000000000000000001',audience='0x0000000000000000000000000000000000000002',challenge='0x'+'01'.repeat(32);
 const request=disclosureRequest({launcher,audience,purpose:'Verify eligibility',challenge,expiry:200n},100n);
 const receipt={...request,expiry:'190'};assert.equal(matchDisclosureRequest(request,receipt,150n),true);
 for(const changed of [{audience:launcher},{launcher:audience},{purpose:'Other'},{challenge:'0x'+'02'.repeat(32)},{expiry:'201'},{expiry:'150'}])assert.throws(()=>matchDisclosureRequest(request,{...receipt,...changed},150n));
 assert.throws(()=>matchDisclosureRequest({...request,extra:'x'},receipt,150n));
 assert.throws(()=>matchDisclosureRequest(request,receipt,200n));
 assert.throws(()=>disclosureRequest({...request,challenge:'0x'+F.toString(16).padStart(64,'0')},100n));
 assert.throws(()=>disclosureRequest({...request,expiry:2592101n},100n));
});
