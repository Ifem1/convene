import test from 'node:test';import assert from 'node:assert/strict';
import {Interface,keccak256,getAddress} from 'ethers';
import abi from '../../../contracts/Convene.abi.json' with {type:'json'};
import {readRound,readRoundAt,readMatchedRound} from '../src/snapshot.js';import {policyDomain,PORTAL} from '../src/protocol.js';
const a=n=>getAddress('0x'+n.toString(16).padStart(40,'0'));
const launcher=a(1),factory=a(2),impl=a(3),portalImpl=a(4),hasher=a(5),creator=a(6),issuer=a(7),verifiers=Array.from({length:6},(_,i)=>a(8+i));
const runtime='0x6000',runtimeHash=keccak256(runtime),hash='0x'+'ab'.repeat(32),other='0x'+'cd'.repeat(32),zero=a(0);
const policy={name:'Pilot',symbol:'P',meta:'',salt:'0x'+'01'.repeat(32),issuer,legacy:zero,trustee:zero,unit:1n,legacyUnit:0n,allocation:1n,conversion:0n,floor:1n,enrollment:100n,cutoff:200n,window:60,minima:[0,0,0,0],batch:3,authority:'0x'+'00'.repeat(32)};
const digest=policyDomain(launcher,policy,creator),round=new Interface(abi),portal=new Interface(['function getLauncher(address) view returns (address)']),fac=new Interface(['function implementation() view returns(address)']);
const libraries=Array.from({length:13},(_,i)=>a(20+i));
const pins={chainId:97,launcher,factory,implementation:impl,portalImplementation:portalImpl,libraries,policy:String(digest),runtime:Object.fromEntries([PORTAL,launcher,factory,impl,portalImpl,hasher,...verifiers,...libraries].map(x=>[getAddress(x),runtimeHash]))};
function provider(changeOnDeadline=false,overrides={}){let changed=false,badImplementation=false;return {change:()=>changed=true,bad:()=>badImplementation=true,
 send:async(method)=>method==='eth_chainId'?'0x61':method==='eth_blockNumber'?'0x14':{hash:changed?other:hash},
 getBlock:async()=>({hash,timestamp:150}),getCode:async()=>runtime,getStorage:async()=>('0x'+(badImplementation?a(15):portalImpl).slice(2).padStart(64,'0')),
 call:async(tx)=>{
  const to=getAddress(tx.to);
  if(to===getAddress(PORTAL))return portal.encodeFunctionResult('getLauncher',[factory]);
  if(to===factory)return fac.encodeFunctionResult('implementation',[impl]);
  const parsed=round.parseTransaction({data:tx.data});const name=parsed.name;
  if(name==='deadline'&&changeOnDeadline)changed=true;
  const values={policy:digest,creator,config:policy,phase:0,mask:0,answered:0,pass:0,frozen:0,issuerRoot:0,outcome:0,token:zero,size:0,rotations:0,hasher,factory,paused:false,pool:zero,reserve:0,remaining:0,legacyLocked:0,deadline:260,fundingRoot:0,deposited:0,verifiers:0,...overrides};
  if(name==='verifiers')values.verifiers=verifiers[Number(parsed.args[0])];
  if(!(name in values))throw Error('Unexpected getter '+name);
  return round.encodeFunctionResult(name,[values[name]]);
 }};}
test('snapshot pins Portal and round implementations, and rejects a changed block',async()=>{
 const p=provider(),s=await readRound(p,abi,launcher,pins);assert.equal(s.policy,digest);assert.equal(s.seats.length,0);assert.equal(s.enrollment,100n);assert.equal(s.deadline,260n);
 p.bad();await assert.rejects(readRound(p,abi,launcher,pins),/Portal implementation changed/);
 const q=provider();q.change();await assert.rejects(readRound(q,abi,launcher,pins),/Snapshot orphaned/);
 await assert.rejects(readRound(provider(true),abi,launcher,pins),/Snapshot orphaned/);
});
test('two RPCs must agree on the entire fixed-height round state',async()=>{
 const p=provider(),q=provider(),s=await readMatchedRound(p,q,abi,launcher,pins,12);assert.equal(s.height,8);assert.equal(s.deadline,260n);
 await assert.rejects(readMatchedRound(p,provider(false,{paused:true}),abi,launcher,pins,12),/sources disagree/);
 await assert.rejects(readMatchedRound(p,p,abi,launcher,pins,12),/two round sources/);
 await assert.rejects(readRoundAt(p,abi,launcher,{...pins,chainId:56},8),/chain 97/);
 await assert.rejects(readRoundAt(p,abi,launcher,pins,-1),/chain 97/);
});
