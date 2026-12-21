import { AbiCoder, keccak256 } from 'ethers';
import {condition,field,funding,h,rights,tree,F} from './notes.js';

export const POLICY_TYPE='tuple(string name,string symbol,string meta,bytes32 salt,address issuer,address legacy,address trustee,uint128 unit,uint128 legacyUnit,uint128 allocation,uint128 conversion,uint128 floor,uint64 enrollment,uint64 cutoff,uint32 window,uint8[4] minima,uint8 batch,bytes32 authority)';
export const PORTAL='0x000042108465206185A077Edc3F3fd2b49060000';
const encode=(types,values)=>AbiCoder.defaultAbiCoder().encode(types,values);
export const policyData=c=>encode([POLICY_TYPE],[c]);
const digest=(...words)=>BigInt(keccak256(encode(words.map(()=> 'uint256'),words)))%F;
export function policyDomain(address,config,creator){
  return digest(97,address,1,keccak256(policyData(config)),creator);
}
function assert(condition){ if(!condition) throw Error('Public snapshot or note mismatch'); }
export function credential(policy,issuance,role,expires){
  field(policy); field(issuance);
  assert(Number.isInteger(role) && role>=0 && role<=3 && expires>0n && expires<2n**64n);
  return h(11,issuance,h(12,role,expires));
}
function pathFor(leaves,leaf,root) {
  assert(leaf!==0n);
  const index=leaves.indexOf(leaf);
  assert(index>=0 && index===leaves.lastIndexOf(leaf));
  const selected=tree(leaves,index);
  assert(selected.root===root);
  return {index,path:selected.path};
}
function fundingWitness(s,n){
  assert(s.policy===n.policy);
  const {leaf,marker}=funding(n),bucket=n.bucket,root=s.roots[bucket];
  return {policy:s.policy,bucket,tree:root,marker,secret:n.secret,blind:n.blind,...pathFor(s.deposits[bucket],leaf,root)};
}
const terms=n=>({thresholds:n.thresholds,minimum:n.minimum,salt:n.salt});
export function enrollment(s,n,role,expires,credentials,slot=s.seats.length){
  const old=s.seats[slot],revision=old?old.revision+1:0;
  const commitment=condition(n,slot);
  assert((role===3)===(n.bucket===1) && expires>=s.cutoff && slot<=s.seats.length && s.deposits[n.bucket].length>=s.batch);
  if(old)assert(old.condition===commitment && old.role===role && old.bucket===n.bucket);
  const leaf=credential(s.policy,h(10,s.policy,n.holder),role,expires);
  const {path,index}=pathFor(credentials,leaf,s.issuerRoot);
  const {owner,output}=rights(n);
  return {...fundingWitness(s,n),issuer_root:s.issuerRoot,cutoff:s.cutoff,role,unique:h(13,s.policy,n.holder),slot,revision,
    condition:commitment,owner_commit:owner,output,holder:n.holder,expires,credential_path:path,credential_index:index,
    ...terms(n),owner_key:n.owner_key,terminal:n.terminal};
}
export function consent(s,n,slot,successor,expiry){
  const old=s.seats[slot], {owner,output,refund}=rights(n);
  assert(n.policy===s.policy && old.owner===owner && old.output===output && old.condition===condition(n,slot));
  assert(expiry<=s.cutoff && expiry>0n && successor.policy===s.policy && successor.slot===slot && successor.revision===old.revision+1);
  assert(successor.role===old.role && successor.bucket===old.bucket && successor.condition===old.condition);
  return {policy:s.policy,slot,revision:old.revision,condition:old.condition,role:old.role,bucket:old.bucket,current_owner:owner,
    current_output:output,new_owner:successor.owner_commit,new_output:successor.output,marker:successor.marker,refund,expiry,
    owner_key:n.owner_key,terminal:n.terminal,refund_key:n.refund_key};
}
// Only use a chain-derived snapshot. Never answer a remote party's proposed mask.
export function decision(s,n,slot){
  const seat=s.seats[slot], counts=[0,0,0,0];
  assert(s.policy===n.policy && seat.owner===rights(n).owner && condition(n,slot)===seat.condition);
  assert((s.mask & (1<<slot)) && !(s.answered & (1<<slot)) && s.mask < (1<<s.seats.length));
  let total=0n;
  for(const [i,v] of s.seats.entries()) if(s.mask & (1<<i)){
    counts[v.role]++;
    if(v.bucket===0)total+=s.unit;
  }
  const result=total>=n.minimum && counts.every((v,i)=>v>=n.thresholds[i]);
  return {chain:97,launcher:BigInt(s.launcher),version:1,policy:s.policy,frozen:s.frozen,pass:s.pass,mask_hash:digest(s.frozen,s.pass,s.mask),
    counts,total_quote:total,slot,revision:seat.revision,condition:seat.condition,result,...terms(n)};
}
export function outcomeLeaves(s){
  assert(s.phase===4 || s.phase===5);
  const leaves=Array(16).fill(0n);
  for(const [i,v] of s.seats.entries())leaves[i]=h(s.phase===4 && s.mask&(1<<i)?21:20,v.bucket,v.output);
  for(const [i,v] of s.credits.entries())leaves[8+i]=h(20,v.bucket,v.output);
  assert(tree(leaves).root===s.outcome);
  return leaves;
}
function entitlement(s,n,replaced){
  assert(s.policy===n.policy);
  const {output,refund}=rights(n), selected=replaced?refund:output;
  const leaves=outcomeLeaves(s), branch=Number(leaves.includes(h(21,n.bucket,selected)));
  const leaf=h(20+branch,n.bucket,selected);
  return {policy:s.policy,tree:s.outcome,branch,bucket:n.bucket,owner_key:n.owner_key,terminal:replaced?n.refund_key:n.terminal,...pathFor(leaves,leaf,s.outcome)};
}
function payment(s,n,branch,recipient,expiry){
  assert(BigInt(recipient)>0n && BigInt(recipient)<2n**160n && expiry>0n && expiry<2n**64n);
  const asset=branch?s.token:n.bucket?s.legacy:0n;
  const amount=branch?(n.bucket?s.conversion:s.allocation):(n.bucket?s.legacyUnit:s.unit);
  return {asset:BigInt(asset),amount,recipient:BigInt(recipient),fee:0,expiry};
}
export function redeem(s,n,recipient,expiry,replaced=false){
  const e=entitlement(s,n,replaced);
  return {...e,marker:h(14,s.policy,e.terminal),...payment(s,n,e.branch,recipient,expiry)};
}
export function reclaim(s,n,recipient,expiry){
  return {...fundingWitness(s,n),...payment(s,n,0,recipient,expiry)};
}
export function disclose(s,n,{audience,purpose,challenge,expiry},replaced=false){
  return {...entitlement(s,n,replaced),audience:field(audience),purpose:field(purpose),challenge:field(challenge),expiry};
}
