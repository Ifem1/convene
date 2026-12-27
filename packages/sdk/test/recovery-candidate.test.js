import test from 'node:test';
import assert from 'node:assert/strict';
import {createNote,funding,rights,tree,h} from '../src/notes.js';
import {recoveryCandidate} from '../src/recovery-candidate.js';

function fixture(bucket=0){
 const note=createNote(111n,bucket,[0,0,0,0],0n),leaf=funding(note).leaf;
 const deposits=[[],[]],roots=[0n,0n];deposits[bucket]=[leaf];roots[bucket]=tree([leaf]).root;
 return {note,s:{policy:111n,deposits,roots,seats:[],credits:[],phase:0,timestamp:90n,cutoff:100n,mask:0}};
}
function terminal(s,phase,mask){
 const leaves=Array(16).fill(0n);
 for(const [i,seat] of s.seats.entries())leaves[i]=h(phase===4&&(mask&(1<<i))?21:20,seat.bucket,seat.output);
 for(const [i,credit] of s.credits.entries())leaves[8+i]=h(20,credit.bucket,credit.output);
 Object.assign(s,{phase,mask,outcome:tree(leaves).root});
}
for(const bucket of [0,1])test(`recovery chooses safe candidates for asset bucket ${bucket}`,()=>{
 const {note,s}=fixture(bucket);
 assert.equal(recoveryCandidate(s,note).method,'wait');
 s.timestamp=100n;assert.equal(recoveryCandidate(s,note).method,'unused');
 s.seats.push({bucket,output:rights(note).output});assert.equal(recoveryCandidate(s,note).method,'wait');
 terminal(s,4,1);assert.equal(recoveryCandidate(s,note).method,'allocation');
 terminal(s,4,0);assert.equal(recoveryCandidate(s,note).method,'refund');
 terminal(s,5,1);assert.equal(recoveryCandidate(s,note).method,'refund');
 s.seats=[];s.credits=[{bucket,output:rights(note).refund}];terminal(s,4,0);
 assert.deepEqual(recoveryCandidate(s,note),{method:'departed',spent:'unknown'});
 s.seats=[{bucket,output:rights(note).output}];assert.throws(()=>recoveryCandidate(s,note),/Ambiguous entitlement/);
});
test('recovery rejects incomplete, inconsistent and ambiguous public snapshots',()=>{
 const {note,s}=fixture();
 const other=createNote(111n,0,[0,0,0,0],0n);
 assert.equal(recoveryCandidate(s,other).method,'not-deposited');
 assert.throws(()=>recoveryCandidate({...s,policy:112n},note),/Invalid recovery snapshot/);
 assert.throws(()=>recoveryCandidate({...s,roots:[1n,0n]},note),/Incomplete funding inventory/);
 assert.throws(()=>recoveryCandidate({...s,roots:[s.roots[0],1n]},note),/Incomplete funding inventory/);
 assert.throws(()=>recoveryCandidate({...s,mask:2},note),/Invalid recovery snapshot/);
 const duplicated=[funding(note).leaf,funding(note).leaf];
 assert.throws(()=>recoveryCandidate({...s,deposits:[duplicated,[]],roots:[tree(duplicated).root,0n]},note),/Ambiguous funding/);
 const duplicateOtherBucket=[funding(note).leaf];
 assert.throws(()=>recoveryCandidate({...s,deposits:[s.deposits[0],duplicateOtherBucket],roots:[s.roots[0],tree(duplicateOtherBucket).root]},note),/Ambiguous funding/);
 assert.throws(()=>recoveryCandidate({...s,seats:[{bucket:0,output:12n},{bucket:1,output:12n}]},note),/Invalid entitlement inventory/);
 s.seats=[{bucket:0,output:rights(note).output}];terminal(s,4,1);s.outcome=1n;
 assert.throws(()=>recoveryCandidate(s,note),/mismatch/);
});
