import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Interface} from 'ethers';
import abi from '../../../contracts/Convene.abi.json' with {type:'json'};
import {transactionForProof,transactionForReplacement,connectWallet,submitDirect} from '../src/transactions.js';
const file=name=>readFileSync('contracts/fixtures/'+name);
const proof=new Uint8Array(file('launch0.proof'));
const words=file('launch0.pub').toString('hex').match(/.{64}/g).map(x=>'0x'+x);
const params=Object.fromEntries(['policy','tree','marker','branch','bucket','asset','amount','recipient','fee','expiry'].map((x,i)=>[x,words[i]]));
const launcher='0xF2d56940EAf6D7B643a213c5c175DE44c1B0f4B4';
test('proof transaction preserves the complete verified statement and rejects altered fields',()=>{
 const tx=transactionForProof('redeem',params,{proof,publicInputs:words},launcher);
 const [e]=new Interface(abi).decodeFunctionData('redeem',tx.data);
 assert.deepEqual(Array.from(e.inputs),words.map(BigInt));
 assert.equal(e.proof,'0x'+Buffer.from(proof).toString('hex'));
 assert.throws(()=>transactionForProof('redeem',{...params,recipient:'1'},{proof,publicInputs:words},launcher));
 assert.throws(()=>transactionForProof('redeem',params,{proof:proof.slice(1),publicInputs:words},launcher));
 assert.throws(()=>transactionForProof('unknown',params,{proof,publicInputs:words},launcher));
});
test('wallet checks chain before requesting accounts and confirmation detects orphaned blocks',async()=>{
 let requested=false;
 await assert.rejects(connectWallet({request:async({method})=>{if(method==='eth_requestAccounts')requested=true;return '0x38';}}));
 assert.equal(requested,false);
 const states=[],addr='0x0000000000000000000000000000000000000001';
 const receipt={status:1,blockNumber:20,blockHash:'0xabc'};
 const signer={getAddress:async()=>addr,sendTransaction:async()=>({hash:'0x123',wait:async()=>receipt})};
 const wallet={address:addr,provider:{send:async(method)=>method==='eth_chainId'?'0x61':{hash:'0xdef'},getSigner:async()=>signer,call:async()=>{},estimateGas:async()=>2n}};
 await assert.rejects(submitDirect(wallet,{chainId:97,to:addr,data:'0x',value:0n},{onUpdate:x=>states.push(x.state)}));
 assert.deepEqual(states,['awaiting_signature','pending','orphaned']);
});


test('replacement calldata binds both verified statements to identical terms and funding',()=>{
 const load=(name,keys)=>{const raw=file(name+'.pub').toString('hex').match(/.{64}/g).map(x=>'0x'+x);return {params:Object.fromEntries(keys.map((k,i)=>[k,raw[i]])),result:{proof:new Uint8Array(file(name+'.proof')),publicInputs:raw}};};
 const a=load('replace',['policy','bucket','tree','marker','issuer_root','cutoff','role','unique','slot','revision','condition','owner_commit','output']);
 const b=load('consent',['policy','slot','revision','condition','role','bucket','current_owner','current_output','new_owner','new_output','marker','refund','expiry']);
 const tx=transactionForReplacement(a.params,a.result,b.params,b.result,launcher);
 assert.equal(new Interface(abi).parseTransaction({data:tx.data}).name,'substitute');
 const changed={...b.params,marker:'1'};
 assert.throws(()=>transactionForReplacement(a.params,a.result,changed,b.result,launcher));
 const wrong={...a.params,revision:a.params.revision};const wrongAuth={...b.params,revision:a.params.revision};
 assert.throws(()=>transactionForReplacement(wrong,a.result,wrongAuth,b.result,launcher));
});
