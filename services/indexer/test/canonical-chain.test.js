import test from 'node:test';
import assert from 'node:assert/strict';
import { createChain, reconcile, publicLogs } from '../src/canonical-chain.js';

const hash = n => '0x' + BigInt(n).toString(16).padStart(64, '0');
const address = '0x' + 'ab'.repeat(20);
const log = (block, n, transactionIndex = 0) => ({ blockNumber: block.number, blockHash: block.hash, transactionHash: hash(100 + n), transactionIndex, logIndex: n, address, topics: [hash(7)], data: '0x12' });
const block = (number, id, parentHash, indexes = []) => { const b = { number, hash: hash(id), parentHash, logs: [] }; b.logs = indexes.map(i => log(b, i)); return b; };
const initial = () => createChain({ chainId: 97, anchor: { number: 100, hash: hash(1) }, confirmations: 2 });

test('append sorts public logs, tracks depth and deduplicates repeated batches', () => {
  const a = block(101, 2, hash(1), [2, 1]); const b = block(102, 3, a.hash, [3]);
  const one = reconcile(initial(), [a, b]);
  assert.deepEqual(publicLogs(one.state).map(e => [e.logIndex, e.confirmed]), [[1, true], [2, true], [3, false]]);
  const again = reconcile(one.state, [a, b]);
  assert.deepEqual(again.added, []); assert.deepEqual(again.removed, []);
});

test('reorg removes orphaned public events and replaces branch atomically', () => {
  const a = block(101, 2, hash(1), [1]); const b = block(102, 3, a.hash, [2]);
  const old = reconcile(initial(), [a, b]).state;
  const fork = block(102, 4, a.hash, [3]); const c = block(103, 5, fork.hash, [4]);
  const next = reconcile(old, [fork, c]);
  assert.deepEqual(next.removed.map(x => x.hash), [b.hash]);
  assert.deepEqual(next.added.map(x => x.hash), [fork.hash, c.hash]);
  assert.deepEqual(publicLogs(next.state).map(x => x.logIndex), [1, 3, 4]);
  assert.deepEqual(publicLogs(old).map(x => x.logIndex), [1, 2]);
});

test('rejects gaps, wrong ancestry, stale tips, duplicate logs and conflicting same-block data', () => {
  const a = block(101, 2, hash(1), [1]); const b = block(102, 3, a.hash, [2]);
  const state = reconcile(initial(), [a, b]).state;
  assert.throws(() => reconcile(state, [a]), /older/);
  assert.throws(() => reconcile(state, [block(103, 8, hash(99))]), /unknown parent/);
  assert.throws(() => reconcile(initial(), [a, block(103, 5, a.hash)]), /contiguous/);
  assert.throws(() => reconcile(initial(), [block(101, 2, hash(1), [1, 1])]), /duplicate/);
  const altered = block(101, 2, hash(1), [2]);
  assert.throws(() => reconcile(state, [altered, b]), /conflicting/);
  assert.equal(publicLogs(state).length, 2);
});

test('copies allowed public fields and rejects cross-chain or malformed log identities', () => {
  assert.throws(() => createChain({ chainId: 56, anchor: { number: 1, hash: hash(1) }, confirmations: 1 }), /97/);
  const a = block(101, 2, hash(1), [1]); a.logs[0].secret = 'must not be retained';
  const state = reconcile(initial(), [a]).state;
  a.logs[0].topics[0] = hash(900); a.logs[0].data = '0x';
  assert.equal('secret' in publicLogs(state)[0], false);
  assert.equal(publicLogs(state)[0].topics[0], hash(7));
  const wrong = block(102, 3, hash(2), [1]); wrong.logs[0].blockHash = hash(9);
  assert.throws(() => reconcile(state, [wrong]), /belong/);
});

test('a reorg can revoke depth confirmation without preserving orphan logs', () => {
  const a = block(101, 2, hash(1), [1]);
  const b = block(102, 3, a.hash, [2]);
  const c = block(103, 4, b.hash, [3]);
  const state = reconcile(initial(), [a, b, c]).state;
  assert.equal(publicLogs(state).find(e => e.logIndex === 2).confirmed, true);
  const b2 = block(102, 5, a.hash, [4]);
  const c2 = block(103, 6, b2.hash, [5]);
  const next = reconcile(state, [b2, c2]);
  assert.deepEqual(next.removed.map(x => x.hash), [b.hash, c.hash]);
  assert.equal(publicLogs(next.state).some(e => e.logIndex === 2), false);
  assert.equal(publicLogs(next.state).find(e => e.logIndex === 5).confirmed, false);
});
