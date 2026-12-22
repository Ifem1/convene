// Synthetic only. All values are public test vectors. Neither read nor accept user notes.
import { Noir } from '@noir-lang/noir_js';
import { execFileSync } from 'node:child_process';
import { readFileSync as read, writeFileSync as write, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { AbiCoder, getCreateAddress, keccak256, toBeHex } from 'ethers';
import assert from 'node:assert/strict';
import { h, tree, condition, rights, funding, F } from '../packages/sdk/src/notes.js';
import { clearInventory } from '../packages/policy/src/clearing.js';

const variant=process.argv[2]??'';
assert(['','floor','below','exits','lean','leanbelow','micro'].includes(variant));
const dir='contracts/fixtures/'+(variant==='exits'?'':variant), tmp=mkdtempSync(tmpdir()+'/convene-synthetic-');
process.on('exit',()=>rmSync(tmp,{recursive:true,force:true}));
const crs=process.env.CONVENE_CRS_DIR;
assert(crs);
const enc=(types,values)=>AbiCoder.defaultAbiCoder().encode(types,values);
const words=(...args)=>enc(args.map(()=> 'uint256'),args);
const digest=(...args)=>BigInt(keccak256(words(...args)));
const fieldHash=(...args)=>digest(...args)%F;
const bin=(name,hex)=>write(dir+name,Buffer.from(hex.slice(2),'hex'));
const issuer=toBeHex(0xabc123n,20), creator=toBeHex(0xabc124n,20), deployer=toBeHex(0xabc125n,20);
const factory=getCreateAddress({from:deployer,nonce:0});
const launcher=getCreateAddress({from:factory,nonce:2});
const unit=10n**18n, cutoff=2000000000, expiry=cutoff+100000;
const nativeUnit=(variant==='lean'||variant==='micro')?252525252525252526n:variant==='leanbelow'?252525252525252525n:variant==='floor'?unit/2n:variant==='below'?unit/2n-1n:2n*unit;
const allocation=(variant==='lean'||variant==='leanbelow'||variant==='micro'?1250n:62500n)*unit;
const legacyUnit=variant==='micro'?unit/1000n:unit;
const legacy='0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd';
const token='0x948993af7121aA6a47CD5B37F00c634371F87777';
const config=enc(['tuple(string,string,string,bytes32,address,address,address,uint128,uint128,uint128,uint128,uint128,uint64,uint64,uint32,uint8[4],uint8,bytes32)'],
  [['Convene Pilot','CVP','ipfs://convene-pilot',toBeHex(0x16ce92b,32),issuer,legacy,creator,nativeUnit,legacyUnit,allocation,allocation,3n*nativeUnit,cutoff-2000,cutoff,3600,[2,1,0,0],3,toBeHex(42,32)]]);
bin('policy',config);
const policy=fieldHash(97,launcher,1,keccak256(config),creator);
const metrics=[],manifest={};
const strings=x=>Array.isArray(x)?x.map(strings):typeof x==='boolean'?x:String(x);
const artifacts={};
async function prove(p,name,params,invalid=[]) {
  const source='circuits/protocol/'+p+'/target/'+p+'.json';
  const artifact=artifacts[p]??=JSON.parse(read(source));
  const program=new Noir(artifact);
  const inputs=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,strings(v)]));
  const fields=artifact.abi.parameters.filter(x=>x.visibility==='public').map(x=>x.name);
  manifest[p]=fields;
  for (const mutation of invalid) await assert.rejects(program.execute(inputs({...params,...mutation})));
  const start=performance.now();
  const {witness}=await program.execute(inputs(params));
  const split=performance.now();
  write(tmp+'/w.gz',witness);
  execFileSync('bb',['prove','-b',source,'-k','evidence/proofs/'+p+'/vk','-w',tmp+'/w.gz','-c',crs,'-o',tmp,'--verifier_target','evm','--verify'],{stdio:['ignore','ignore','pipe']});
  const end=performance.now();
  const proof=read(tmp+'/proof'), pub=read(tmp+'/public_inputs');
  assert.equal('0x'+pub.toString('hex'),words(...fields.flatMap(k=>params[k]).map(BigInt)));
  write(dir+name+'.proof',proof);
  write(dir+name+'.pub',pub);
  metrics.push({p,name,negativeWitnessCases:invalid.length,bytes:proof.length,publicWords:pub.length/32,witnessMs:split-start,proveAndVerifyMs:end-split});
  console.log(name,proof.length,Math.round(end-start)+'ms');
}
const roles=['liquidity','builder','supporter','legacy'];
const deposits=[],notes=[],creds=[],buckets=[[],[]],role=[0,0,1,2,2,3,3,3,0,2];
for(let i=0;i<10;i++) {
  const base=BigInt(100*i),bucket=Number(role[i]===3);
  const n={policy,bucket,secret:base+1n,blind:base+2n,owner_key:base+3n,terminal:base+4n,holder:base+5n,refund_key:base+6n,salt:i===8?7n:base+7n,
    thresholds:i===2?[2,0,0,0]:[0,1,0,0],minimum:0n};
  notes.push(n);
  const {leaf}=funding(n);
  deposits.push(leaf);
  if(variant!=='micro' || i!==9) buckets[bucket].push(leaf);
  creds.push(h(11,h(10,policy,n.holder),h(12,role[i],expiry)));
}
const issuer_root=tree(creds).root;
bin('deposits',words(issuer_root,...deposits));
const roots=buckets.map(x=>tree(x).root);
const funded=i=>{
  const n=notes[i],{leaf,marker}=funding(n), list=buckets[n.bucket],index=list.indexOf(leaf);
  return {policy,bucket:n.bucket,tree:roots[n.bucket],marker,secret:n.secret,blind:n.blind,index,path:tree(list,index).path};
};
const owner=i=>({owner_key:notes[i].owner_key,terminal:notes[i].terminal});
const terms=i=>({thresholds:notes[i].thresholds,minimum:notes[i].minimum,salt:notes[i].salt});
const enrol=(i,slot,revision)=>({
  ...funded(i),issuer_root,cutoff,role:role[i],unique:h(13,policy,notes[i].holder),
  slot,revision,condition:condition(notes[i],slot),owner_commit:rights(notes[i]).owner,output:rights(notes[i]).output,
  holder:notes[i].holder,expires:expiry,credential_path:tree(creds,i).path,credential_index:i,...terms(i),...owner(i)
});
const old=rights(notes[0]),replacement=rights(notes[8]);
const consent={policy,slot:0,revision:0,condition:condition(notes[0],0),role:0,bucket:0,current_owner:old.owner,current_output:old.output,
  new_owner:replacement.owner,new_output:replacement.output,marker:funded(8).marker,refund:old.refund,expiry:cutoff-1,...owner(0),refund_key:notes[0].refund_key};
if(variant!=='exits')await prove('consent','consent',consent,[{owner_key:42n},{terminal:77n},{refund_key:33n}]);
const payout={asset:0,amount:nativeUnit,recipient:0xabc200,fee:0,expiry};
if(variant==='exits'){
  const failed=[0,2,3,4,5,6,7],leaves=failed.map(i=>h(20,notes[i].bucket,rights(notes[i]).output));
  for(const [index,i] of failed.entries()){
    const {root,path}=tree(leaves,index),bucket=notes[i].bucket;
    await prove('redeem','failedRefund'+index,{...payout,policy,tree:root,branch:0,bucket,recipient:0xabc201+index,amount:bucket?unit:2n*unit,
      asset:bucket?BigInt(legacy):0n,marker:h(14,policy,notes[i].terminal),...owner(i),path,index});
  }
  for(const i of [0,1,8])await prove('reclaim','unused'+i,{...funded(i),...payout,recipient:0xabc260+i});
  write('evidence/proofs/exit-benchmarks.json',JSON.stringify({cpu:cpus()[0].model,node:process.version,metrics},null,2)+'\n');
  process.exit(0);
}
if(variant!=='micro')await prove('reclaim','reclaim',{...funded(9),...payout},[{index:0},{marker:5n}]);
const enrollmentDigest=(prev,x)=>digest(prev,x.slot,x.revision,x.role,x.bucket,x.condition,x.owner_commit,x.output,x.unique,x.marker,issuer_root);
const trace=async(prefix,ids,includeReplacement)=>{
  let registry=0n;
  for (const [slot,i] of ids.entries()){
    const x=enrol(i,slot,0);
    if(!prefix || prefix==='worst' || slot!==0) await prove('enroll',prefix+'enroll'+slot,x,slot===0?[{holder:19n},{index:14},{thresholds:[9,0,0,0]},{expires:cutoff-1},{terminal:8n}]:[]);
    registry=enrollmentDigest(registry,x);
  }
  if(includeReplacement){
    const x=enrol(8,0,1);
    await prove('enroll','replace',x);
    registry=digest(enrollmentDigest(registry,x),old.refund);
    ids[0]=8;
  }
  const frozen=fieldHash(policy,registry,issuer_root,...roots,ids.length);
  const result=clearInventory(roles,ids.map((i,k)=>({id:String(k),role:roles[role[i]],quote:notes[i].bucket?0n:nativeUnit,minQuote:notes[i].minimum,thresholds:notes[i].thresholds})));
  for (const [pass,{counts,quote,decisions}] of result.passes.entries()){
    const mask=decisions.reduce((s,v)=>s|(1<<Number(v.id)),0);
    for (const {id,keep} of decisions){
      const slot=Number(id),i=ids[slot];
      await prove('decision',prefix+'d'+pass+'-'+slot,{chain:97,launcher:BigInt(launcher),version:1,policy,frozen,pass,mask_hash:fieldHash(frozen,pass,mask),counts,total_quote:quote,slot,revision:Number(i===8),condition:condition(notes[i],slot),result:keep,...terms(i)},[{result:!keep},{salt:91n}]);
    }
  }
  return ids;
};
const ids=await trace('',[0,1,2,3,4,5,6,7],true);
if(variant==='micro'){
  const leaves=ids.map(i=>h(21,notes[i].bucket,rights(notes[i]).output));
  leaves.push(h(20,0,old.refund));
  for(const [index,i] of [...ids,0].entries()){
    const {root,path}=tree(leaves,index),bucket=notes[i].bucket;
    const terminal=index===8?notes[i].refund_key:notes[i].terminal;
    const branch=Number(index<8);
    await prove('redeem','launch'+index,{policy,tree:root,branch,bucket,recipient:0xabc201+index,fee:0,expiry,
      amount:branch?allocation:bucket?legacyUnit:nativeUnit,asset:branch?BigInt(token):bucket?BigInt(legacy):0n,
      marker:h(14,policy,terminal),...owner(i),terminal,path,index});
  }
}
if(variant){
  write('evidence/proofs/'+variant+'-benchmarks.json',JSON.stringify({cpu:cpus()[0].model,node:process.version,metrics},null,2)+'\n');
  process.exit(0);
}
for(const success of [false,true]){
  const leaves=ids.map(i=>h(success?21:20,notes[i].bucket,rights(notes[i]).output));
  leaves.push(h(20,0,old.refund));
  for(const [index,i] of [...ids,0].entries()){
    const {root,path}=tree(leaves,index),bucket=notes[i].bucket;
    const terminal=index===8?notes[i].refund_key:notes[i].terminal;
    const branch=Number(success&&index<8);
    const privateFields={...owner(i),terminal,path,index};
    const statement={policy,tree:root,branch,bucket};
    await prove('redeem',(success?'launch':'cancel')+index,{...statement,...payout,recipient:0xabc201+index,amount:branch?62500n*unit:bucket?unit:2n*unit,
      asset:branch?BigInt(token):bucket?BigInt(legacy):0n,marker:h(14,policy,terminal),...privateFields},[{index:15},{owner_key:18n}]);
    if(success&&index===5) await prove('disclose','disclose',{...statement,audience:101,purpose:102,challenge:103,expiry,...privateFields},[{terminal:19n}]);
  }
}
await trace('fail',[0,2,3,4,5,6,7],false);
for(let i=0;i<8;i++) notes[i].thresholds=[0,0,0,0];
// One seat drops per pass using role-count predicates. LP, LP, builder,
// supporter, supporter, legacy, legacy, legacy.
for (const [i,[r,t]] of [[3,4],[0,2],[0,1],[1,1],[2,2],[2,1],[3,3],[3,2]].entries()) notes[i].thresholds[r]=t;
await trace('worst',[0,1,2,3,4,5,6,7],false);
assert.equal(metrics.filter(x=>x.name.startsWith('worstd')).length,36);
write('circuits/protocol/public-inputs.json',JSON.stringify(manifest,null,2)+'\n');
write('evidence/proofs/synthetic-benchmarks.json',JSON.stringify({cpu:cpus()[0].model,node:process.version,metrics},null,2)+'\n');
