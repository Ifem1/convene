import test from 'node:test';
import assert from 'node:assert/strict';
import * as age from 'age-encryption';
import {Wallet} from 'ethers';
import {createNote} from '../../packages/sdk/src/notes.js';
import {encryptOwnerBundle} from '../lib/owner-handover.js';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('owner handover encrypts synthetic wallets and notes to the requested recipient',async()=>{
 const identity=await age.generateIdentity(),recipient=await age.identityToRecipient(identity),wallet=Wallet.createRandom();
 const vault={chainId:97,wallets:[{role:'synthetic',address:wallet.address,privateKey:wallet.privateKey}]};
 const note=JSON.parse(JSON.stringify(createNote(111n,0,[0,0,0,0],0n),(_,v)=>typeof v==='bigint'?String(v):v));
 const notes=[{name:'synthetic-note-0.age',note}],cipher=await encryptOwnerBundle(vault,notes,recipient);
 assert(!Buffer.from(cipher).includes(Buffer.from(wallet.privateKey)));
 assert(!Buffer.from(cipher).includes(Buffer.from(note.secret)));
 const d=new age.Decrypter();d.addIdentity(identity);
 assert.deepEqual(JSON.parse(await d.decrypt(cipher,'text')),{version:1,chainId:97,wallets:vault.wallets,notes});
 const other=new age.Decrypter();other.addIdentity(await age.generateIdentity());await assert.rejects(other.decrypt(cipher,'text'));
 await assert.rejects(encryptOwnerBundle(vault,[notes[0],notes[0]],recipient),/Invalid handover note/);
 await assert.rejects(encryptOwnerBundle(vault,[{...notes[0],name:'../note.age'}],recipient),/Invalid handover note/);
 await assert.rejects(encryptOwnerBundle({...vault,chainId:56},notes,recipient),/Invalid handover/);
 await assert.rejects(encryptOwnerBundle({...vault,wallets:[{...vault.wallets[0],address:Wallet.createRandom().address}]},notes,recipient),/Invalid handover wallet/);
});

test('vault command creates a restricted owner bundle including synthetic notes and refuses overwrite',async()=>{
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});
 const home=mkdtempSync(join(root,'handover-')),dir=join(home,'.local/state/convene-97');
 mkdirSync(join(home,'.local/state'),{recursive:true,mode:0o700});
 const run=(...args)=>spawnSync(process.execPath,['scripts/role-vault.js',...args],{env:{...process.env,HOME:home},encoding:'utf8'});
 try{
  assert.equal(run('init').status,0);
  const localIdentity=readFileSync(join(dir,'local.identity'),'utf8'),enc=new age.Encrypter();enc.addRecipient(await age.identityToRecipient(localIdentity));
  const note=JSON.parse(JSON.stringify(createNote(111n,0,[0,0,0,0],0n),(_,v)=>typeof v==='bigint'?String(v):v));
  writeFileSync(join(dir,'synthetic-note-0.age'),await enc.encrypt(JSON.stringify(note)),{mode:0o600,flag:'wx'});
  const ownerIdentity=await age.generateIdentity(),recipient=await age.identityToRecipient(ownerIdentity),result=run('handover',recipient);
  assert.equal(result.status,0);assert(!result.stdout.includes(note.secret));
  const file=join(dir,'owner.age');assert.equal(statSync(file).mode&0o077,0);
  const d=new age.Decrypter();d.addIdentity(ownerIdentity);const bundle=JSON.parse(await d.decrypt(readFileSync(file),'text'));
  assert.equal(bundle.wallets.length,25);assert.equal(bundle.notes.length,1);assert.deepEqual(bundle.notes[0].note,note);
  assert.notEqual(run('handover',recipient).status,0);
 }finally{rmSync(home,{recursive:true,force:true});}
});
