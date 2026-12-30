// Local synthetic-run preparation. This module must never send a note,
// witness, plan, participant ordering or selected marker to a service.
import {Interface,getAddress} from 'ethers';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
import fields from '../../circuits/protocol/public-inputs.json' with {type:'json'};
import {funding} from '../../packages/sdk/src/notes.js';
import {recoveryCandidate} from '../../packages/sdk/src/recovery-candidate.js';
import {reclaim,redeem} from '../../packages/sdk/src/protocol.js';
import {proveLocal} from '../../packages/sdk/src/local-prover.js';

const iface=new Interface(abi),zero='0x0000000000000000000000000000000000000000';
const words=(kind,params)=>fields[kind].flatMap(key=>params[key]).map(BigInt);

// A missing marker in public logs does not prove it was never spent. The
// contract and a fresh preflight remain authoritative, including after reorgs.
export function planRecovery(snapshot,entries,expiry,publicPaidMarkers){
 if(!snapshot||!Array.isArray(entries)||entries.length>32||typeof expiry!=='bigint'||expiry<=0n||expiry>=2n**64n||!(publicPaidMarkers instanceof Set))throw Error('Invalid recovery plan');
 const launcher=getAddress(snapshot.launcher),leaves=new Set();
 return entries.map((entry,index)=>{
  const note=entry?.note,recipient=getAddress(entry?.recipient);
  if(recipient===zero||recipient===launcher)throw Error('Invalid recovery recipient');
  const leaf=funding(note).leaf;if(leaves.has(leaf))throw Error('Duplicate recovery note');leaves.add(leaf);
  const candidate=recoveryCandidate(snapshot,note).method,label='recovery-'+index;
  if(candidate==='wait'||candidate==='not-deposited')return {label,method:candidate,status:'not-ready'};
  const kind=candidate==='unused'?'reclaim':'redeem';
  const params=kind==='reclaim'?reclaim(snapshot,note,recipient,expiry):redeem(snapshot,note,recipient,expiry,candidate==='departed');
  if(kind==='redeem'&&Boolean(params.branch)!==(candidate==='allocation'))throw Error('Recovery branch mismatch');
  return {label,method:candidate,kind,params,recipient,status:publicPaidMarkers.has(params.marker)?'observed-paid':'not-observed'};
 });
}

// This checks the entire public statement and canonical calldata, not proof
// validity. New proofs must come from proveLocal; the contract verifies them.
export function validateRecoveryCall(label,tx,{launcher,sender,plans}){
 const plan=plans.find(p=>p.label===label);
 if(!plan?.params||getAddress(tx.from)!==getAddress(sender)||getAddress(tx.to)!==getAddress(launcher)||BigInt(tx.value)!==0n)throw Error('Unexpected recovery transaction');
 const decoded=iface.parseTransaction({data:tx.data,value:tx.value});
 if(!decoded||decoded.name!==plan.kind||iface.encodeFunctionData(decoded.fragment,decoded.args)!==tx.data)throw Error('Unexpected recovery transaction');
 const e=decoded.args[0],expected=words(plan.kind,plan.params);
 if(e.inputs.length!==expected.length||e.inputs.some((x,i)=>x!==expected[i])||(e.proof.length-2)/2!==7232)throw Error('Unexpected recovery statement');
}

export async function buildRecoveryCall(plan,launcher,snapshotTimestamp){
 if(!plan?.params||plan.status!=='not-observed'||typeof snapshotTimestamp!=='bigint'||plan.params.expiry<=snapshotTimestamp)throw Error('Recovery proof not available');
 const evidence=await proveLocal(plan.kind,plan.params);
 return {to:getAddress(launcher),data:iface.encodeFunctionData(plan.kind,[evidence]),value:0n};
}
