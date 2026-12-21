import test from 'node:test';
import assert from 'node:assert/strict';
import { clearInventory, checkExternalCriteria } from '../src/clearing.js';

const roles = ['lp', 'builder', 'community'];
const seat = (id, role, thresholds = [0, 0, 0], quote = 1n, minQuote = 0n) => ({ id, role, thresholds, quote, minQuote });

test('eight-seat simultaneous cascade and stability', () => {
  const slots = [
    seat('a', 'lp', [0, 1, 0]), seat('b', 'builder', [2, 0, 0]),
    seat('c', 'community', [0, 1, 0]), seat('d', 'community'),
    seat('e', 'community'), seat('f', 'community'), seat('g', 'community'),
    seat('h', 'community', [0, 0, 8]),
  ];
  const result = clearInventory(roles, slots);
  assert.deepEqual(result.passes.map(p => p.decisions.filter(d => !d.keep).map(d => d.id)), [['b', 'h'], ['a', 'c'], []]);
  assert.deepEqual(result.accepted, ['d', 'e', 'f', 'g']);
});

test('self counts, circular dependencies, zero and empty', () => {
  assert.deepEqual(clearInventory(roles, [seat('a', 'lp', [1, 1, 0]), seat('b', 'builder', [1, 1, 0])]).accepted, ['a', 'b']);
  assert.deepEqual(clearInventory(roles, [seat('a', 'lp', [0, 0, 0])]).accepted, ['a']);
  assert.deepEqual(clearInventory(roles, []).passes, [{ counts: [0, 0, 0], quote: 0n, decisions: [] }]);
});

test('quote evaluated from current cohort using exact integer arithmetic', () => {
  const slots = [seat('a', 'lp', [0, 0, 0], 10n, 11n), seat('b', 'builder', [2, 0, 0], 1n)];
  assert.deepEqual(clearInventory(roles, slots).passes.map(p => p.decisions.filter(d => !d.keep).map(d => d.id)), [['b'], ['a'], []]);
});

test('greatest feasible subset matches brute force across all small threshold configurations', () => {
  // Two roles, three slots. Independently enumerate every subset and compare
  // against the union of feasible subsets, for all role and threshold choices.
  const rs = ['x', 'y'];
  for (let roleBits = 0; roleBits < 8; roleBits++) {
    for (let spec = 0; spec < 729; spec++) {
      let code = spec;
      const slots = Array.from({ length: 3 }, (_, i) => {
        const a = code % 3; code = Math.floor(code / 3);
        const b = code % 3; code = Math.floor(code / 3);
        return { id: String(i), role: rs[(roleBits >> i) & 1], thresholds: [a, b], quote: 1n, minQuote: 0n };
      });
      let union = 0;
      for (let mask = 0; mask < 8; mask++) {
        const group = slots.filter((_, i) => mask & (1 << i));
        const counts = rs.map(r => group.filter(s => s.role === r).length);
        if (group.every(s => s.thresholds.every((v, i) => counts[i] >= v))) union |= mask;
      }
      const expected = slots.filter((_, i) => union & (1 << i)).map(s => s.id);
      assert.deepEqual(clearInventory(rs, slots).accepted, expected);
    }
  }
});

test('public criteria report separate failures for final cohort', () => {
  const slots = [seat('a', 'lp', [0, 0, 0], 2n)];
  assert.deepEqual(checkExternalCriteria(roles, slots, ['a'], { roleMinima: [1, 1, 0], minSeats: 3, minQuote: 2n, availableReserve: 5n, requiredReserve: 6n }), { roleMinima: false, quoteFloor: true, privacyMinimum: false, reserve: false });
});

test('reject malformed inventory and arithmetic overflow', () => {
  assert.throws(() => clearInventory(roles, [seat('a', 'lp'), seat('a', 'lp')]));
  assert.throws(() => clearInventory(roles, [seat('a', 'unknown')]));
  assert.throws(() => clearInventory(roles, [seat('a', 'lp', [-1, 0, 0])]));
  assert.throws(() => clearInventory(roles, [seat('a', 'lp', [0, 0, 0], -1n)]));
  assert.throws(() => clearInventory(roles, [seat('a', 'lp', [0, 0, 0], (1n << 256n) - 1n), seat('b', 'lp')]));
  assert.throws(() => checkExternalCriteria(roles, [seat('a', 'lp')], ['a', 'a'], {}));
});

test('eight single-seat removals require 36 decisions plus empty stability check', () => {
  const rs = ['member'];
  const slots = Array.from({ length: 8 }, (_, i) => ({
    id: `seat-${i}`, role: 'member', thresholds: [i === 0 ? 0 : 9 - i],
    quote: 1n, minQuote: i === 0 ? 9n : 0n,
  }));
  const result = clearInventory(rs, slots);
  assert.deepEqual(result.passes.map(pass => pass.decisions.length), [8, 7, 6, 5, 4, 3, 2, 1, 0]);
  assert.deepEqual(result.passes.map(pass => pass.decisions.filter(d => !d.keep).length), [1, 1, 1, 1, 1, 1, 1, 1, 0]);
  assert.equal(result.passes.reduce((sum, pass) => sum + pass.decisions.length, 0), 36);
  assert.deepEqual(result.accepted, []);
});

test('random bounded cohorts match exhaustive independent quote-aware feasible-set oracle', () => {
  // Deterministic synthetic inputs, for reproducibility; not cryptographic randomness.
  let seed = 0x51a7b00b;
  const random = max => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % max; };
  for (let trial = 0; trial < 300; trial++) {
    const size = 1 + random(8);
    const slots = Array.from({ length: size }, (_, i) => ({
      id: String(i), role: roles[random(roles.length)],
      thresholds: roles.map(() => random(5)), quote: BigInt(random(5)), minQuote: BigInt(random(18)),
    }));
    let feasibleUnion = 0;
    for (let mask = 0; mask < (1 << size); mask++) {
      const members = slots.filter((_, i) => (mask & (1 << i)) !== 0);
      const counts = roles.map(role => members.filter(member => member.role === role).length);
      const quote = members.reduce((sum, member) => sum + member.quote, 0n);
      if (members.every(member => member.thresholds.every((v, i) => counts[i] >= v) && quote >= member.minQuote)) feasibleUnion |= mask;
    }
    const expected = slots.filter((_, i) => (feasibleUnion & (1 << i)) !== 0).map(member => member.id);
    const result = clearInventory(roles, slots);
    assert.deepEqual(result.accepted, expected, `trial ${trial}`);
    const reversed = clearInventory(roles, slots.toReversed()).accepted.toSorted();
    assert.deepEqual(reversed, expected.toSorted(), `order invariance, trial ${trial}`);
  }
});
