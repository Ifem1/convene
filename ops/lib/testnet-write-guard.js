// Defense-in-depth validation for a future locally scoped Testnet transport.
// It does not validate proof statements, policy semantics or authorize a
// transaction. The journey authorizer and onchain verifiers remain mandatory.
import {Transaction,getAddress} from 'ethers';
const zero='0x0000000000000000000000000000000000000000';

function uint(value){
 if(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value))throw Error('Invalid write policy');
 const n=BigInt(value);if(n>=2n**256n)throw Error('Invalid write policy');return n;
}
export function assessTestnetRawTransaction(raw,journal,policy){
 if(typeof raw!=='string'||raw.length>2_000_000||!/^0x(?:[0-9a-fA-F]{2})+$/.test(raw)||
    !journal||journal.chainId!==97||!Array.isArray(journal.transactions)||!policy||policy.chainId!==97||
    !Array.isArray(policy.senders)||!policy.senders.length||!Array.isArray(policy.rules)||!policy.rules.length)throw Error('Invalid write request');
 const gasCap=uint(policy.gasLimitCap),priceCap=uint(policy.gasPriceCapWei),minimumBalance=uint(policy.minimumBalanceWei);
 if(gasCap===0n||priceCap===0n)throw Error('Invalid write policy');
 const senders=policy.senders.map(getAddress);if(senders.includes(zero)||new Set(senders).size!==senders.length)throw Error('Invalid write policy');
 const rules=policy.rules.map(rule=>{
  if(!rule||!Array.isArray(rule.selectors)||typeof rule.allowEmptyData!=='boolean'||rule.selectors.some(x=>typeof x!=='string'||!/^0x[0-9a-f]{8}$/.test(x))||new Set(rule.selectors).size!==rule.selectors.length)throw Error('Invalid write policy');
  return {to:getAddress(rule.to),selectors:rule.selectors,allowEmptyData:rule.allowEmptyData,maxValue:uint(rule.maxValueWei)};
 });
 if(rules.some(rule=>rule.to===zero)||new Set(rules.map(rule=>rule.to)).size!==rules.length)throw Error('Invalid write policy');
 const tx=Transaction.from(raw);
 if(!tx.isSigned()||tx.chainId!==97n||tx.type!==0||tx.to===null||tx.serialized.toLowerCase()!==raw.toLowerCase()||!senders.includes(tx.from)||
    tx.gasLimit===0n||tx.gasLimit>gasCap||tx.gasPrice===null||tx.gasPrice===0n||tx.gasPrice>priceCap)throw Error('Transaction outside write policy');
 const rule=rules.find(item=>item.to===tx.to);
 if(!rule||tx.value>rule.maxValue||(tx.data==='0x'?!rule.allowEmptyData:tx.data.length<10||!rule.selectors.includes(tx.data.slice(0,10).toLowerCase())))throw Error('Transaction outside write policy');
 const matching=journal.transactions.filter(entry=>entry?.hash===tx.hash);
 if(matching.length!==1||matching[0].state!=='prepared'||journal.transactions.filter(entry=>entry?.state==='prepared').length!==1)throw Error('Transaction is not uniquely journaled');
 return {hash:tx.hash,from:tx.from,nonce:tx.nonce,maximumCost:tx.value+tx.gasLimit*tx.gasPrice,minimumBalance};
}
export function validateTestnetRawTransaction(raw,journal,policy){return assessTestnetRawTransaction(raw,journal,policy).hash;}
