import test from 'node:test';import assert from 'node:assert/strict';import {comparePreflights} from '../src/preflight-compare.js';
test('matching pinned public preflights exclude only unpinned gas-price observations',()=>{
 const first={chainId:97,block:100,blockHash:'0x'+'ab'.repeat(32),gasPriceWei:'1',registrationSimulation:'passed',pinnedRuntimeCount:25,deployerBalanceWei:'123',budget:{peakWei:'5',fundingShortfallWei:'0'}};
 const second={...first,gasPriceWei:'2'};assert.deepEqual(comparePreflights(first,second).gasPriceObservationsWei,['1','2']);
 for(const changed of [{block:101},{blockHash:'0x'+'cd'.repeat(32)},{chainId:56},{deployerBalanceWei:'124'},{registrationSimulation:'failed'},{budget:{...first.budget,peakWei:'6'}},{gasPriceWei:'garbage'}])assert.throws(()=>comparePreflights(first,{...second,...changed}));
});
