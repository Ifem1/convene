import test from 'node:test';
import assert from 'node:assert/strict';
import {Interface} from 'ethers';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
import fields from '../../circuits/protocol/public-inputs.json' with {type:'json'};
import {PORTAL,policyData,policyDomain,credential,enrollment,consent,decision} from '../../packages/sdk/src/protocol.js';
import {createNote,funding,rights,condition,h,tree} from '../../packages/sdk/src/notes.js';
import {syntheticAuthorizer} from '../lib/synthetic-authorization.js';

const a=n=>'0x'+n.toString(16).padStart(40,'0'),creator=a(1),issuer=a(2),trustee=a(3),launcher=a(4),factory=a(5),legacy=a(6),frozen=999n,expiry=3000n;
const round=new Interface(abi),portal=new Interface(['function newLauncher(address,bytes) payable returns(address)']),token=new Interface(['function deposit() payable','function approve(address,uint256) returns(bool)']);
const config={name:'Synthetic',symbol:'SYN',meta:'',salt:'0x'+'01'.repeat(32),issuer,legacy,trustee,unit:10n,legacyUnit:2n,allocation:30n,conversion:30n,floor:50n,enrollment:1000n,cutoff:2000n,window:60,minima:[2,1,0,3],batch:3,authority:'0x'+'02'.repeat(32)};
const roles=[0,0,1,2,2,3,3,3,0],policy=policyDomain(launcher,config,creator);
const notes=roles.map((role,i)=>createNote(policy,role===3?1:0,i===2?[2,0,0,0]:[0,1,0,0],0n));notes[8].salt=notes[0].salt;
const deposits=[notes.filter(n=>n.bucket===0).map(n=>funding(n).leaf),notes.filter(n=>n.bucket===1).map(n=>funding(n).leaf)];
const credentials=notes.map((n,i)=>credential(policy,h(10,policy,n.holder),roles[i],expiry)),issuerRoot=tree(credentials).root;
const base={policy,launcher,cutoff:config.cutoff,batch:3,unit:config.unit,legacyUnit:config.legacyUnit,allocation:config.allocation,conversion:config.conversion,legacy,token:a(0),roots:deposits.map(x=>tree(x).root),deposits,issuerRoot,seats:[],credits:[]};
const seats=notes.slice(0,8).map((n,i)=>({role:roles[i],bucket:n.bucket,revision:0,condition:condition(n,i),...rights(n)}));
const next=enrollment({...base,seats},notes[8],0,expiry,credentials,0),oldConsent=consent({...base,seats},notes[0],0,next,config.cutoff-1n);
const finalSeats=[{role:0,bucket:0,revision:1,condition:next.condition,...rights(notes[8])},...seats.slice(1)];
const auth=syntheticAuthorizer({factory,launcher,creator,config,notes,expiry,frozen});
const tx=(from,to,data,value=0n)=>({chainId:97,from,to,data,value:String(value)});
const proof=(kind,params)=>({inputs:fields[kind].flatMap(key=>params[key]).map(BigInt),proof:'0x'+'00'.repeat(kind==='enroll'?7616:7232)});

test('synthetic journey authorizer binds funding and policy-specific proof statements',()=>{
 const register=tx(creator,PORTAL,portal.encodeFunctionData('newLauncher',[factory,policyData(config)]));assert.doesNotThrow(()=>auth('register',register));
 assert.throws(()=>auth('register',{...register,from:issuer}),/Unexpected synthetic transaction/);
 assert.throws(()=>auth('register',tx(creator,PORTAL,portal.encodeFunctionData('newLauncher',[a(7),policyData(config)]))),/Unexpected registration/);
 assert.doesNotThrow(()=>auth('attest',tx(trustee,launcher,round.encodeFunctionData('attestLegacy',[config.authority]))));
 assert.doesNotThrow(()=>auth('issuer-root',tx(issuer,launcher,round.encodeFunctionData('publishRoot',[issuerRoot]))));
 assert.doesNotThrow(()=>auth('wrap-legacy',tx(creator,legacy,token.encodeFunctionData('deposit'),6n)));
 assert.doesNotThrow(()=>auth('approve-legacy',tx(creator,legacy,token.encodeFunctionData('approve',[launcher,6n]))));
 assert.throws(()=>auth('approve-legacy',tx(creator,legacy,token.encodeFunctionData('approve',[a(7),6n]))),/Unexpected approval/);
 for(let i=0;i<9;i++){
  const note=notes[i],deposit=tx(creator,launcher,round.encodeFunctionData('deposit',[note.bucket,funding(note).leaf]),note.bucket?0n:config.unit);
  assert.doesNotThrow(()=>auth('deposit-'+i,deposit));assert.throws(()=>auth('deposit-'+i,{...deposit,value:'1'}),/Unexpected synthetic transaction/);
 }
 for(let i=0;i<8;i++){
  const params=enrollment({...base,seats:seats.slice(0,i)},notes[i],roles[i],expiry,credentials),e=proof('enroll',params);
  const input=tx(creator,launcher,round.encodeFunctionData('enroll',[e]));assert.doesNotThrow(()=>auth('enroll-'+i,input));
  for(let field=0;field<e.inputs.length;field++){
   const altered={...e,inputs:[...e.inputs]};altered.inputs[field]++;
   assert.throws(()=>auth('enroll-'+i,tx(creator,launcher,round.encodeFunctionData('enroll',[altered]))),/Unexpected proof statement/);
  }
 }
 const replacement=tx(creator,launcher,round.encodeFunctionData('substitute',[proof('enroll',next),proof('consent',oldConsent)]));
 assert.doesNotThrow(()=>auth('replacement',replacement));
 for(const kind of ['enroll','consent']){
  const params=kind==='enroll'?next:oldConsent,original=proof(kind,params);
  for(let field=0;field<original.inputs.length;field++){
   const changed={...original,inputs:[...original.inputs]};changed.inputs[field]++;
   const pair=kind==='enroll'?[changed,proof('consent',oldConsent)]:[proof('enroll',next),changed];
   assert.throws(()=>auth('replacement',tx(creator,launcher,round.encodeFunctionData('substitute',pair))),/Unexpected proof statement/);
  }
 }
 assert.doesNotThrow(()=>auth('freeze',tx(creator,launcher,round.encodeFunctionData('freeze'))));
 for(let slot=0;slot<8;slot++){
  const note=slot===0?notes[8]:notes[slot],params=decision({...base,seats:finalSeats,frozen,mask:255,pass:0,answered:0},note,slot);
  const e=proof('decision',params);assert.doesNotThrow(()=>auth('decision-'+slot,tx(creator,launcher,round.encodeFunctionData('submitDecision',[e]))));
  if(slot===0)for(let field=0;field<e.inputs.length;field++){
   const changed={...e,inputs:[...e.inputs]};changed.inputs[field]++;
   assert.throws(()=>auth('decision-'+slot,tx(creator,launcher,round.encodeFunctionData('submitDecision',[changed]))),/Unexpected proof statement/);
  }
 }
 const launch=tx(creator,launcher,round.encodeFunctionData('executeLaunch',[policy,frozen,255]));assert.doesNotThrow(()=>auth('launch',launch));
 assert.throws(()=>auth('launch',tx(creator,launcher,round.encodeFunctionData('executeLaunch',[policy,frozen,127]))),/Unexpected launch/);
 assert.throws(()=>auth('launch',{...launch,data:launch.data+'00'}),/Unexpected synthetic calldata/);
 assert.throws(()=>auth('unknown',launch),/Unknown synthetic journey step/);
});
