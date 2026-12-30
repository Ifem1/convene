import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import * as age from 'age-encryption';
import {IntentStore} from '../lib/intent-store.js';

const from='0x0000000000000000000000000000000000000011',to='0x0000000000000000000000000000000000000022';
test('encrypted intents survive restart and refuse altered dispatch or authorization',async()=>{
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});const dir=mkdtempSync(join(root,'intent-'));
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),request={chainId:97,from,to,data:'0x'+'ab'.repeat(64),value:'100'};
 let builds=0;const validate=async(label,tx)=>{if(label!=='deposit-0'||tx.from!==from||tx.to!==to||tx.value!=='100')throw Error('Unauthorized intent');};
 try{
  const store=new IntentStore({dir,identity,recipient,validate}),intent=await store.getOrCreate('deposit-0',async()=>{builds++;return request;});
  const path=join(dir,'intent-deposit-0.age');assert.equal(statSync(path).mode&0o077,0);assert(!readFileSync(path).includes(Buffer.from(request.data)));
  assert.equal(intent.label,'deposit-0');assert.equal(builds,1);
  const restarted=new IntentStore({dir,identity,recipient,validate});
  assert.deepEqual(await restarted.getOrCreate('deposit-0',async()=>{throw Error('must not rebuild');}),intent);
  await restarted.validateDispatch('deposit-0',{from,to,data:request.data,value:100n});
  await assert.rejects(restarted.validateDispatch('deposit-0',{from,to,data:'0x00',value:100n}),/differs/);
  await assert.rejects(restarted.validateDispatch('deposit-0',{from,to,data:request.data,value:101n}),/differs/);
  await assert.rejects(restarted.getOrCreate('../bad',async()=>request),/Invalid intent label/);
  await assert.rejects(restarted.getOrCreate('bad',async()=>({...request,chainId:56})),/Invalid transaction intent/);
  const restricted=new IntentStore({dir,identity,recipient,validate:()=>{throw Error('Denied');}});
  await assert.rejects(restricted.load('deposit-0'),/Denied/);
  writeFileSync(path,Buffer.from('corrupt'),{mode:0o600});await assert.rejects(restarted.load('deposit-0'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
