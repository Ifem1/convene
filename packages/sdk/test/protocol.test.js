import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNote,backupNote,restoreNote,rights,condition,h,tree,funding} from '../src/notes.js';
import {decision,enrollment,credential,redeem,disclose,consent,reclaim} from '../src/protocol.js';
import manifest from '../../../circuits/protocol/public-inputs.json' with {type:'json'};

const note=()=>createNote(111n,0,[1,0,0,0],0n);
test('encrypted note restoration preserves commitments and enforces round',async()=>{
  const n=note(),password='synthetic password for tests',data=await backupNote(n,password);
  assert.deepEqual(await restoreNote(data,password,111n),n);
  await assert.rejects(restoreNote(data,password,112n));
  assert.notDeepEqual(rights(n),rights(note()));
  assert.notEqual(funding(n).leaf,funding(n).marker);
  assert.notEqual(condition(n,0),condition(n,1));
});
test('complete bucket paths and scoped ownership rotate with fresh refund rights',()=>{
  const n=note(),m={...note(),salt:n.salt},list=[n,m,note()],deposits=list.map(v=>funding(v).leaf);
  const credentials=list.map(x=>credential(111n,h(10,111n,x.holder),0,99n));
  const s={policy:111n,launcher:8n,cutoff:98n,batch:3,unit:10n,allocation:12n,token:777n,issuerRoot:tree(credentials).root,roots:[tree(deposits).root],deposits:[deposits],seats:[],credits:[]};
  const x=enrollment(s,n,0,99n,credentials);
  assert.equal(x.marker,reclaim(s,n,1n,99n).marker);
  assert.throws(()=>enrollment(s,n,0,97n,credentials));
  assert.throws(()=>enrollment(s,n,0,99n,credentials.slice(0,1)));
  s.seats.push({role:0,bucket:0,condition:x.condition,revision:0,...rights(n)});
  const y=enrollment(s,m,0,99n,credentials,0);
  assert.throws(()=>consent(s,n,0,{...y,role:1},98n));
  assert.equal(consent(s,n,0,y,98n).refund,rights(n).refund);
  s.seats[0]={...s.seats[0],...rights(m),revision:1};
  Object.assign(s,{pass:0,mask:1,answered:0,frozen:8n});
  assert.throws(()=>decision(s,n,0));
  assert.equal(decision(s,m,0).result,true);
  assert.throws(()=>decision({...s,answered:1},m,0));
  s.credits.push({bucket:0,output:rights(n).refund});
  const outcome=tag=>tree([h(tag,0,rights(m).output),...Array(7).fill(0n),h(20,0,rights(n).refund)]).root;
  s.phase=4;s.outcome=outcome(21);
  assert.throws(()=>redeem(s,n,1n,200n));
  assert.equal(redeem(s,n,1n,200n,true).amount,10n);
  const claim=redeem(s,m,1n,200n);
  assert.equal(claim.amount,12n);
  assert.equal('marker' in disclose(s,m,{audience:1n,purpose:2n,challenge:3n,expiry:400n}),false);
  s.phase=5;s.outcome=outcome(20);
  assert.equal(redeem(s,m,2n,200n).marker,claim.marker);
});
test('redemption ABI has no public slot, owner, funding, credential or path identifiers',()=>{
  assert.deepEqual(manifest.redeem,['policy','tree','marker','branch','bucket','asset','amount','recipient','fee','expiry']);
  for (const [name,fields] of Object.entries(manifest)) {
    const source=readFileSync('circuits/protocol/'+name+'/src/main.nr','utf8');
    assert.deepEqual([...source.matchAll(/(\w+): pub /g)].map(x=>x[1]),fields);
  }
});

import {generateIdentity,identityToRecipient,Decrypter} from 'age-encryption';
import {sealTerms,openTerms} from '../src/transfer.js';
test('recipient-specific condition transfer preserves fresh spending secrets and rejects stale revisions',async()=>{
  const issuer=note(),successor=note(),identity=await generateIdentity(),recipient=await identityToRecipient(identity);
  const snapshot={policy:issuer.policy,seats:[{revision:0,bucket:0,...rights(issuer),condition:condition(issuer,0)}]};
  await assert.rejects(sealTerms(snapshot,issuer,0,recipient,false));
  const ciphertext=await sealTerms(snapshot,issuer,0,recipient,true);
  const check=new Decrypter();check.addIdentity(identity);
  const decoded=JSON.parse(await check.decrypt(ciphertext,'text'));
  assert.deepEqual(Object.keys(decoded),['version','policy','slot','revision','thresholds','minimum','salt']);
  const next=await openTerms(snapshot,successor,0,identity,ciphertext);
  assert.equal(condition(next,0),condition(issuer,0));
  assert.deepEqual(rights(next),rights(successor));
  assert.deepEqual(funding(next),funding(successor));
  await assert.rejects(openTerms(snapshot,successor,0,await generateIdentity(),ciphertext));
  snapshot.seats[0].revision++;
  await assert.rejects(openTerms(snapshot,successor,0,identity,ciphertext));
});
