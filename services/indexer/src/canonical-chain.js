/**
 * Pure, in-memory chain reconciliation for public EVM logs only.
 * This is not an RPC client, durable database, finality guarantee, or a
 * participant-data store. Callers must obtain blocks from a trusted source.
 */
const HASH = /^0x[0-9a-f]{64}$/;
const ADDRESS = /^0x[0-9a-f]{40}$/;
const BYTES = /^0x(?:[0-9a-f]{2})*$/;
const integer = value => Number.isSafeInteger(value) && value >= 0;

function canonicalHash(value, label) {
  if (typeof value !== 'string' || !HASH.test(value)) throw new TypeError(`${label} must be a lowercase 32-byte hex string`);
  return value;
}
function blockIdentity(block) {
  if (!block || !integer(block.number)) throw new TypeError('invalid block number');
  canonicalHash(block.hash, 'block hash');
  canonicalHash(block.parentHash, 'parent hash');
}
function copyLog(log, block) {
  if (!log || !integer(log.logIndex) || !integer(log.transactionIndex)) throw new TypeError('invalid log position');
  canonicalHash(log.transactionHash, 'transaction hash');
  if (log.blockHash !== block.hash || log.blockNumber !== block.number) throw new TypeError('log does not belong to block');
  if (typeof log.address !== 'string' || !ADDRESS.test(log.address)) throw new TypeError('invalid log address');
  if (!Array.isArray(log.topics) || log.topics.length > 4 || log.topics.some(topic => typeof topic !== 'string' || !HASH.test(topic))) throw new TypeError('invalid log topics');
  if (typeof log.data !== 'string' || !BYTES.test(log.data)) throw new TypeError('invalid log data');
  // Explicit allow-list: caller-provided metadata, secrets, and objects are not stored.
  return { blockNumber: block.number, blockHash: block.hash, transactionHash: log.transactionHash,
    transactionIndex: log.transactionIndex, logIndex: log.logIndex, address: log.address,
    topics: log.topics.slice(), data: log.data };
}
function copyBlock(block) {
  blockIdentity(block);
  if (!Array.isArray(block.logs)) throw new TypeError('block logs required');
  const logs = block.logs.map(log => copyLog(log, block)).sort((a, b) => a.logIndex - b.logIndex);
  for (let i = 1; i < logs.length; i++) {
    if (logs[i - 1].logIndex === logs[i].logIndex) throw new TypeError('duplicate block log index');
    if (logs[i - 1].transactionIndex > logs[i].transactionIndex) throw new TypeError('inconsistent transaction order');
  }
  return { number: block.number, hash: block.hash, parentHash: block.parentHash, logs };
}

/** Create a pinned chain-97 starting checkpoint. The anchor has no projected logs. */
export function createChain({ chainId, anchor, confirmations }) {
  if (chainId !== 97) throw new TypeError('only BSC Testnet chain 97 is supported');
  if (!anchor || !integer(anchor.number)) throw new TypeError('invalid anchor number');
  canonicalHash(anchor.hash, 'anchor hash');
  if (!Number.isSafeInteger(confirmations) || confirmations < 1) throw new TypeError('confirmations must be positive');
  return { chainId, anchor: { number: anchor.number, hash: anchor.hash }, confirmations, blocks: [] };
}

/**
 * Replace a suffix with a complete, contiguous canonical candidate.
 * Callers must validate source authenticity and provide every log for watched
 * contracts. Incomplete RPC responses cannot be detected by this component.
 * Shorter candidates are rejected to avoid truncating on delayed RPC replies;
 * callers should resync when the canonical tip is behind the current tip.
 */
export function reconcile(state, candidate) {
  if (!state || state.chainId !== 97 || !Array.isArray(state.blocks) || !Array.isArray(candidate)) throw new TypeError('invalid state or candidate');
  if (candidate.length === 0) return { state, removed: [], added: [] };
  const incoming = candidate.map(copyBlock);
  const chain = [state.anchor, ...state.blocks];
  const first = incoming[0];
  const ancestorIndex = chain.findIndex(block => block.hash === first.parentHash && block.number === first.number - 1);
  if (ancestorIndex < 0) throw new RangeError('unknown parent: resync from a known checkpoint');
  const allHashes = new Set(chain.slice(0, ancestorIndex + 1).map(block => block.hash));
  let parent = chain[ancestorIndex];
  for (const block of incoming) {
    if (block.number !== parent.number + 1 || block.parentHash !== parent.hash) throw new TypeError('candidate is not contiguous');
    if (allHashes.has(block.hash)) throw new TypeError('duplicate block hash');
    allHashes.add(block.hash);
    parent = block;
  }
  const currentTip = chain[chain.length - 1];
  if (incoming.at(-1).number < currentTip.number) throw new RangeError('candidate tip is older than current tip');
  const oldSuffix = state.blocks.slice(ancestorIndex);
  let common = 0;
  while (common < oldSuffix.length && common < incoming.length && oldSuffix[common].hash === incoming[common].hash) {
    // Same block hash with different log content signals inconsistent provider data.
    if (JSON.stringify(oldSuffix[common]) !== JSON.stringify(incoming[common])) throw new TypeError('conflicting logs for existing block');
    common++;
  }
  const removed = oldSuffix.slice(common);
  const added = incoming.slice(common);
  const blocks = [...state.blocks.slice(0, ancestorIndex), ...incoming];
  return { state: { chainId: state.chainId, anchor: { ...state.anchor }, confirmations: state.confirmations, blocks }, removed, added };
}

/** Confirmations are a depth-based offchain status, not BSC consensus finality. */
export function publicLogs(state) {
  const tip = state.blocks.at(-1)?.number ?? state.anchor.number;
  return state.blocks.flatMap(block => block.logs.map(log => ({ ...log, topics: log.topics.slice(),
    confirmations: tip - block.number + 1, confirmed: tip - block.number + 1 >= state.confirmations })));
}
