import test from 'node:test';
import assert from 'node:assert/strict';
import {syntheticSuccessBudget} from '../src/launch-budget.js';
test('indicative five-seat budget reproduces the tested synthetic collateral rounding',()=>{
 const x=syntheticSuccessBudget({priceUsdWad:600n*10n**18n,multiplierBps:10000n,deployerBalanceWei:0n});
 assert.equal(x.unitWei,252525252525252526n);
 assert.equal(x.acceptedWei,1262626262626262630n);
 assert.equal(x.peakWei,1518151515151515156n);
 assert.equal(x.fundingShortfallWei,x.peakWei);assert.equal(x.balanceAbovePeakBeforeGasWei,0n);
 const funded=syntheticSuccessBudget({priceUsdWad:600n*10n**18n,multiplierBps:10000n,deployerBalanceWei:x.peakWei+123n});
 assert.equal(funded.fundingShortfallWei,0n);assert.equal(funded.balanceAbovePeakBeforeGasWei,123n);
});
test('budget rounds up and refuses zero, negative, and malformed observations',()=>{
 const x=syntheticSuccessBudget({priceUsdWad:601n*10n**18n,multiplierBps:10000n,deployerBalanceWei:1n});
 assert(x.acceptedWei>=x.minQuoteWei);assert(x.acceptedWei-x.minQuoteWei<5n);
 for(const value of [0n,-1n,1])assert.throws(()=>syntheticSuccessBudget({priceUsdWad:value,multiplierBps:10000n,deployerBalanceWei:0n}));
 assert.throws(()=>syntheticSuccessBudget({priceUsdWad:1n,multiplierBps:0n,deployerBalanceWei:0n}));
 assert.throws(()=>syntheticSuccessBudget({priceUsdWad:1n,multiplierBps:10000n,deployerBalanceWei:-1n}));
});
