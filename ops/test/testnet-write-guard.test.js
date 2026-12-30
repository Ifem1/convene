import test from 'node:test';
import assert from 'node:assert/strict';
import {Wallet,Transaction} from 'ethers';
import {validateTestnetRawTransaction} from '../lib/testnet-write-guard.js';

test('write guard permits only a signed chain-97 transaction in the prepared journal and scoped policy',async()=>{
 const wallet=Wallet.createRandom(),other=Wallet.createRandom(),to='0x0000000000000000000000000000000000000022',wrong='0x0000000000000000000000000000000000000033';
 const policy={chainId:97,senders:[wallet.address],gasLimitCap:'100000',gasPriceCapWei:'100',minimumBalanceWei:'1000',rules:[{to,selectors:['0x12345678'],allowEmptyData:false,maxValueWei:'10'}]};
 const sign=(overrides={})=>wallet.signTransaction({chainId:97,type:0,nonce:0,gasLimit:50000n,gasPrice:10n,to,value:1n,data:'0x12345678',...overrides});
 const journal=raw=>({chainId:97,transactions:[{label:'synthetic',hash:Transaction.from(raw).hash,state:'prepared'}]});
 const raw=await sign();assert.equal(validateTestnetRawTransaction(raw,journal(raw),policy),Transaction.from(raw).hash);
 for(const changes of [{chainId:56},{to:wrong},{value:11n},{gasLimit:100001n},{gasPrice:101n},{data:'0xabcdef01'},{data:'0x'},{data:'0x1234'}]){
  const candidate=await sign(changes);assert.throws(()=>validateTestnetRawTransaction(candidate,journal(candidate),policy),/outside write policy/);
 }
 const fromOther=await other.signTransaction({chainId:97,type:0,nonce:0,gasLimit:50000n,gasPrice:10n,to,value:1n,data:'0x12345678'});
 assert.throws(()=>validateTestnetRawTransaction(fromOther,journal(fromOther),policy),/outside write policy/);
 assert.throws(()=>validateTestnetRawTransaction(raw,{chainId:97,transactions:[]},policy),/not uniquely journaled/);
 const duplicate=journal(raw);duplicate.transactions.push({...duplicate.transactions[0],state:'confirmed'});
 assert.throws(()=>validateTestnetRawTransaction(raw,duplicate,policy),/not uniquely journaled/);
 const unresolved=journal(raw);unresolved.transactions.push({hash:'0x'+'11'.repeat(32),state:'prepared'});
 assert.throws(()=>validateTestnetRawTransaction(raw,unresolved,policy),/not uniquely journaled/);
 assert.throws(()=>validateTestnetRawTransaction(raw,{...journal(raw),chainId:56},policy),/Invalid write request/);
 assert.throws(()=>validateTestnetRawTransaction(raw,journal(raw),{...policy,rules:[...policy.rules,...policy.rules]}),/Invalid write policy/);
});
