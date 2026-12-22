// Synthetic witness only. Public proof and scope are stored for reproduction.
import {readFileSync,writeFileSync} from 'node:fs';
import {keccak256,toUtf8Bytes} from 'ethers';
import {F,h,rights,tree} from '../packages/sdk/src/notes.js';
import {proveLocal} from '../packages/sdk/src/local-prover.js';
import {disclosureReceipt,inspectDisclosure} from '../packages/sdk/src/disclosure.js';
const words=readFileSync('contracts/fixtures/disclose.pub').toString('hex').match(/.{64}/g).map(x=>BigInt('0x'+x));
const policy=words[0],ids=[8,1,2,3,4,5,6,7],roles=[0,0,1,2,2,3,3,3,0];
function note(i){const base=BigInt(100*i);return {policy,bucket:Number(roles[i]===3),secret:base+1n,blind:base+2n,owner_key:base+3n,terminal:base+4n,holder:base+5n,refund_key:base+6n,salt:i===8?7n:base+7n,thresholds:i===2?[2,0,0,0]:[0,1,0,0],minimum:0n};}
const leaves=ids.map(i=>h(21,note(i).bucket,rights(note(i)).output));leaves.push(h(20,0,rights(note(0)).refund));
const index=5,{root,path}=tree(leaves,index);if(root!==words[1])throw Error('Synthetic root mismatch');
const scope={launcher:'0xF2d56940EAf6D7B643a213c5c175DE44c1B0f4B4',audience:'0x0000000000000000000000000000000000000065',purpose:'Confirm community role',challenge:'0x'+'01'.repeat(32),expiry:2000100000n};
const params={policy,tree:root,branch:1,bucket:1,audience:101n,purpose:BigInt(keccak256(toUtf8Bytes(scope.purpose)))%F,challenge:BigInt(scope.challenge)%F,expiry:scope.expiry,owner_key:note(5).owner_key,terminal:note(5).terminal,path,index};
const proof=await proveLocal('disclose',params),result={proof:Uint8Array.from(Buffer.from(proof.proof.slice(2),'hex')),publicInputs:proof.inputs};
const receipt=disclosureReceipt(params,result,scope);inspectDisclosure(receipt,{chainId:97,launcher:scope.launcher,policy:String(policy)},2000000000n);
writeFileSync('contracts/fixtures/scoped-disclosure.proof',Buffer.from(result.proof));
writeFileSync('contracts/fixtures/scoped-disclosure.pub',Buffer.from(result.publicInputs.map(x=>x.slice(2)).join(''),'hex'));
writeFileSync('evidence/proofs/scoped-disclosure.json',JSON.stringify(receipt,null,2)+'\n');
console.log('PASS: synthetic scoped disclosure proof generated and receipt validated');
