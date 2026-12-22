import test from 'node:test';
import assert from 'node:assert/strict';
import {publicClassUpperBound} from '../src/privacy.js';

test('public class bound includes spent candidates and separates outcome branch and bucket',()=>{
 const s={phase:4,mask:0b101,deposits:[[1,2,3,4],[5,6,7]],seats:[{bucket:0},{bucket:1},{bucket:0}],credits:[{bucket:0},{bucket:1}]};
 assert.equal(publicClassUpperBound(s,'enroll',0),4);
 assert.equal(publicClassUpperBound(s,'unused',1),3);
 assert.equal(publicClassUpperBound(s,'allocation',0),2);
 assert.equal(publicClassUpperBound(s,'allocation',1),0);
 assert.equal(publicClassUpperBound(s,'refund',0),1);
 assert.equal(publicClassUpperBound(s,'departed',1),2);
 s.phase=5;
 assert.equal(publicClassUpperBound(s,'refund',0),3);
 assert.equal(publicClassUpperBound(s,'refund',1),2);
 assert.equal(publicClassUpperBound(s,'allocation',0),0);
});

test('public class bound refuses an incomplete or nonterminal outcome',()=>{
 assert.throws(()=>publicClassUpperBound({deposits:[[]]},'unused',1));
 assert.throws(()=>publicClassUpperBound({phase:3,seats:[],credits:[],mask:0},'refund',0));
 assert.throws(()=>publicClassUpperBound({phase:4,seats:[{bucket:0}],credits:[],mask:2},'allocation',0));
 assert.throws(()=>publicClassUpperBound({},'enroll',2));
});
