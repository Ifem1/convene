import test from 'node:test';
import assert from 'node:assert/strict';
import {Interface} from 'ethers';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
import fields from '../../circuits/protocol/public-inputs.json' with {type:'json'};
import {createNote,funding,rights,tree,h} from '../../packages/sdk/src/notes.js';
import {planRecovery,validateRecoveryCall,buildRecoveryCall} from '../lib/recovery-plan.js';

const launcher='0x0000000000000000000000000000000000000011',sender='0x0000000000000000000000000000000000000022',recipient='0x0000000000000000000000000000000000000033';
const iface=new Interface(abi),zero='0x0000000000000000000000000000000000000000';
function fixture(){
 const notes=[createNote(111n,0,[0,0,0,0],0n),createNote(111n,0,[0,0,0,0],0n),createNote(111n,1,[0,0,0,0],0n),createNote(111n,1,[0,0,0,0],0n)];
 const deposits=[[funding(notes[0]).leaf,funding(notes[1]).leaf],[funding(notes[2]).leaf]],seats=[{bucket:0,output:rights(notes[1]).output}],credits=[{bucket:1,output:rights(notes[2]).refund}];
 const leaves=Array(16).fill(0n);leaves[0]=h(21,0,seats[0].output);leaves[8]=h(20,1,credits[0].output);
 const s={policy:111n,launcher,phase:4,mask:1,timestamp:200n,cutoff:100n,deposits,roots:deposits.map(x=>tree(x).root),seats,credits,outcome:tree(leaves).root,unit:10n,legacyUnit:2n,allocation:30n,conversion:4n,legacy:recipient,token:sender};
 return {s,entries:notes.map(note=>({note,recipient}))};
}
function calldata(plan){const inputs=fields[plan.kind].flatMap(k=>plan.params[k]).map(BigInt);return iface.encodeFunctionData(plan.kind,[{inputs,proof:'0x'+'00'.repeat(7232)}]);}
test('recovery plan handles unused, allocation, displaced and absent notes without exposing witness in transactions',async()=>{
 const {s,entries}=fixture(),initial=planRecovery(s,entries,300n,new Set());
 assert.deepEqual(initial.map(x=>x.method),['unused','allocation','departed','not-deposited']);
 const seen=new Set([initial[2].params.marker]),plans=planRecovery(s,entries,300n,seen);
 assert.deepEqual(plans.map(x=>x.status),['not-observed','not-observed','observed-paid','not-ready']);
 for(const plan of plans.slice(0,3)){
  const data=calldata(plan),tx={from:sender,to:launcher,value:0n,data};
  assert.doesNotThrow(()=>validateRecoveryCall(plan.label,tx,{launcher,sender,plans}));
  const decoded=iface.parseTransaction({data});assert.equal(decoded.name,plan.kind);
  assert(!data.includes(plan.params.secret?.toString(16).padStart(64,'0')??'impossible-secret'));
  assert.throws(()=>validateRecoveryCall(plan.label,{...tx,from:recipient},{launcher,sender,plans}),/Unexpected recovery/);
  assert.throws(()=>validateRecoveryCall(plan.label,{...tx,value:1n},{launcher,sender,plans}),/Unexpected recovery/);
  assert.throws(()=>validateRecoveryCall(plan.label,{...tx,data:data+'00'},{launcher,sender,plans}),/Unexpected recovery/);
  const evidence=decoded.args[0],altered=Array.from(evidence.inputs);altered[0]++;
  const changed=iface.encodeFunctionData(plan.kind,[{inputs:altered,proof:evidence.proof}]);
  assert.throws(()=>validateRecoveryCall(plan.label,{...tx,data:changed},{launcher,sender,plans}),/Unexpected recovery statement/);
 }
 assert.throws(()=>planRecovery(s,[entries[0],entries[0]],300n,new Set()),/Duplicate recovery note/);
 await assert.rejects(buildRecoveryCall(plans[2],launcher,200n),/not available/);
 await assert.rejects(buildRecoveryCall(plans[0],launcher,300n),/not available/);
});
