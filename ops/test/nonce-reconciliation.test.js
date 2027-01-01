import test from 'node:test';import assert from 'node:assert/strict';import {reconcileNonce} from '../lib/nonce-reconciliation.js';
const candidate={hash:'0x'+'12'.repeat(32),from:'0x0000000000000000000000000000000000000001',nonce:7};
const available=()=>({latest:'0x7',pending:'0x7',transaction:null});
const pending=()=>({latest:'0x7',pending:'0x8',transaction:{hash:candidate.hash,from:candidate.from,nonce:'0x7'}});
test('two sources allow an available nonce or the exact pending signed transaction',()=>{
 assert.equal(reconcileNonce(candidate,[available(),available()]),'available');assert.equal(reconcileNonce(candidate,[pending(),pending()]),'exact-pending');
});
test('reconciliation refuses changed, unknown, replaced, mixed or malformed nonce observations',()=>{
 const bad=[{...available(),latest:'0x8',pending:'0x8'}, {...available(),pending:'0x8'}, {...available(),pending:'0x9'}, {...available(),latest:'0x06'}, {...pending(),transaction:{...pending().transaction,hash:'0x'+'34'.repeat(32)}}, {...pending(),transaction:null}];
 for(const row of bad)assert.throws(()=>reconcileNonce(candidate,[available(),row]));
 assert.throws(()=>reconcileNonce(candidate,[pending(),{...pending(),transaction:null}]));
 assert.throws(()=>reconcileNonce(candidate,[available(),available(),available()]));
});
