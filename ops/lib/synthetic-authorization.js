// Authorization for the specific nine-note synthetic test policy only. It is
// not a production coordinator. Callers must independently pin the chain and
// partner contracts, verify current state, and retain permissionless exits.
import {Interface,getAddress} from 'ethers';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
import fields from '../../circuits/protocol/public-inputs.json' with {type:'json'};
import {PORTAL,policyData,policyDomain,credential,enrollment,consent,decision} from '../../packages/sdk/src/protocol.js';
import {funding,rights,condition,h,tree} from '../../packages/sdk/src/notes.js';

const round=new Interface(abi),portal=new Interface(['function newLauncher(address,bytes) payable returns(address)']);
const token=new Interface(['function deposit() payable','function approve(address,uint256) returns(bool)']);
const roles=[0,0,1,2,2,3,3,3,0],zero='0x0000000000000000000000000000000000000000';
const words=(kind,params)=>fields[kind].flatMap(key=>params[key]).map(BigInt);
function evidence(kind,actual,expected){
 const inputs=words(kind,expected),bytes=kind==='enroll'?7616:7232;
 if(actual.inputs.length!==inputs.length||actual.inputs.some((v,i)=>v!==inputs[i])||(actual.proof.length-2)/2!==bytes)throw Error('Unexpected proof statement');
}
function decoded(iface,tx,name){
 const value=iface.parseTransaction({data:tx.data,value:BigInt(tx.value)});
 if(!value||value.name!==name||iface.encodeFunctionData(value.fragment,value.args)!==tx.data)throw Error('Unexpected synthetic calldata');
 return value.args;
}

// `frozen` is used only after freeze and must come from an authenticated chain
// snapshot. Proof bytes themselves are checked by locally pinned verifiers and
// the contract, not by this statement/transaction allowlist.
export function syntheticAuthorizer({factory,launcher,creator,config,notes,expiry,frozen}){
 factory=getAddress(factory);launcher=getAddress(launcher);creator=getAddress(creator);
 const issuer=getAddress(config.issuer),trustee=getAddress(config.trustee),legacy=getAddress(config.legacy),policy=policyDomain(launcher,config,creator);
 if(factory===zero||launcher===zero||creator===zero||issuer===zero||trustee===zero||legacy===zero||!Array.isArray(notes)||notes.length!==9||
    typeof expiry!=='bigint'||expiry<BigInt(config.cutoff)||expiry>=2n**64n||notes.some((note,i)=>note.policy!==policy||note.bucket!==(roles[i]===3?1:0)))throw Error('Invalid synthetic policy');
 const leaves=notes.map(note=>funding(note).leaf);
 if(new Set(leaves).size!==9||condition(notes[0],0)!==condition(notes[8],0))throw Error('Invalid synthetic notes');
 const buckets=[notes.filter(note=>note.bucket===0).map(note=>funding(note).leaf),notes.filter(note=>note.bucket===1).map(note=>funding(note).leaf)];
 const credentials=notes.map((note,i)=>credential(policy,h(10,policy,note.holder),roles[i],expiry)),issuerRoot=tree(credentials).root;
 const owners=notes.map(note=>rights(note).owner),outputs=notes.map(note=>rights(note).output);
 if(new Set(credentials).size!==9||new Set(owners).size!==9||new Set(outputs).size!==9)throw Error('Duplicate synthetic rights');
 const base={policy,launcher,cutoff:BigInt(config.cutoff),batch:Number(config.batch),unit:BigInt(config.unit),legacyUnit:BigInt(config.legacyUnit),
  allocation:BigInt(config.allocation),conversion:BigInt(config.conversion),legacy,token:zero,roots:buckets.map(bucket=>tree(bucket).root),deposits:buckets,issuerRoot,seats:[],credits:[]};
 const initialSeats=notes.slice(0,8).map((note,i)=>({role:roles[i],bucket:note.bucket,revision:0,condition:condition(note,i),...rights(note)}));
 const s={...base,seats:initialSeats},replacement=enrollment(s,notes[8],0,expiry,credentials,0),authorization=consent(s,notes[0],0,replacement,BigInt(config.cutoff)-1n);
 const finalSeats=[{role:0,bucket:0,revision:1,condition:replacement.condition,...rights(notes[8])},...initialSeats.slice(1)];
 return (label,tx)=>{
  if(!tx||tx.chainId!==97||typeof tx.data!=='string'||typeof tx.value!=='string')throw Error('Invalid synthetic transaction');
  const from=getAddress(tx.from),to=getAddress(tx.to),value=BigInt(tx.value);
  const check=(actor,target,amount)=>{if(from!==actor||to!==target||value!==amount)throw Error('Unexpected synthetic transaction');};
  if(label==='register'){
   check(creator,getAddress(PORTAL),0n);const args=decoded(portal,tx,'newLauncher');
   if(getAddress(args[0])!==factory||args[1]!==policyData(config))throw Error('Unexpected registration');return;
  }
  if(label==='attest'){
   check(trustee,launcher,0n);const args=decoded(round,tx,'attestLegacy');if(args[0]!==config.authority)throw Error('Unexpected attestation');return;
  }
  if(label==='issuer-root'){
   check(issuer,launcher,0n);const args=decoded(round,tx,'publishRoot');if(args[0]!==issuerRoot)throw Error('Unexpected issuer root');return;
  }
  if(label==='wrap-legacy'){
   check(creator,legacy,3n*BigInt(config.legacyUnit));decoded(token,tx,'deposit');return;
  }
  if(label==='approve-legacy'){
   check(creator,legacy,0n);const args=decoded(token,tx,'approve');if(getAddress(args[0])!==launcher||args[1]!==3n*BigInt(config.legacyUnit))throw Error('Unexpected approval');return;
  }
  let match=/^deposit-([0-8])$/.exec(label);
  if(match){const i=Number(match[1]),note=notes[i];check(creator,launcher,note.bucket?0n:BigInt(config.unit));const args=decoded(round,tx,'deposit');if(args[0]!==BigInt(note.bucket)||args[1]!==leaves[i])throw Error('Unexpected deposit');return;}
  match=/^enroll-([0-7])$/.exec(label);
  if(match){const i=Number(match[1]);check(creator,launcher,0n);const args=decoded(round,tx,'enroll');evidence('enroll',args[0],enrollment({...base,seats:initialSeats.slice(0,i)},notes[i],roles[i],expiry,credentials));return;}
  if(label==='replacement'){
   check(creator,launcher,0n);const args=decoded(round,tx,'substitute');evidence('enroll',args[0],replacement);evidence('consent',args[1],authorization);return;
  }
  if(label==='freeze'){check(creator,launcher,0n);decoded(round,tx,'freeze');return;}
  match=/^decision-([0-7])$/.exec(label);
  if(match){
   if(typeof frozen!=='bigint'||frozen<=0n)throw Error('Missing authenticated freeze');
   const slot=Number(match[1]),note=slot===0?notes[8]:notes[slot];check(creator,launcher,0n);
   const args=decoded(round,tx,'submitDecision');
   evidence('decision',args[0],decision({...base,seats:finalSeats,frozen,mask:255,pass:0,answered:0},note,slot));return;
  }
  if(label==='launch'){
   if(typeof frozen!=='bigint'||frozen<=0n)throw Error('Missing authenticated freeze');
   check(creator,launcher,0n);const args=decoded(round,tx,'executeLaunch');
   if(args[0]!==policy||args[1]!==frozen||args[2]!==255n)throw Error('Unexpected launch');return;
  }
  throw Error('Unknown synthetic journey step');
 };
}
