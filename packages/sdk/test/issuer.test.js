import test from 'node:test';
import assert from 'node:assert/strict';
import {issuerSnapshot} from '../src/issuer.js';
import {credential} from '../src/protocol.js';
import {F,tree} from '../src/notes.js';
const a={issuance:'42',role:0,expires:'2000000100'},b={issuance:'43',role:1,expires:'2000000200'};
test('issuer snapshot uses the canonical public credential leaves and root',()=>{
 const x=issuerSnapshot(111n,2000000000n,[a,b]);
 assert.deepEqual(x.leaves,[credential(111n,42n,0,2000000100n),credential(111n,43n,1,2000000200n)]);
 assert.equal(x.root,tree(x.leaves).root);
});
test('issuer snapshot rejects duplicate, out-of-scope and malformed entries',()=>{
 for(const entries of [[],[a,a],[{...a,name:'private identity'}],[{...a,expires:'1999999999'}],[{...a,expires:String(2n**64n)}],[{...a,issuance:String(F)}],[{...a,role:4}],Array(17).fill(a)])assert.throws(()=>issuerSnapshot(111n,2000000000n,entries));
});
