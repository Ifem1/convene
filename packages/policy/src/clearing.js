/**
 * Synthetic-data reference model for PRD section 6. This module sees every
 * condition in plaintext. Never send real participant conditions to a server
 * or use its output to authorize a transaction.
 */
const UINT256_MAX = (1n << 256n) - 1n;
const MAX_SLOTS = 8;

function uint(value, name) {
  if (typeof value !== 'bigint' || value < 0n || value > UINT256_MAX) {
    throw new TypeError(`${name} must be a uint256 bigint`);
  }
  return value;
}

function checkedAdd(a, b) {
  const result = a + b;
  if (result > UINT256_MAX) throw new RangeError('quote sum exceeds uint256');
  return result;
}

/** Validate a complete, caller-supplied synthetic inventory, not its provenance. */
function validate(roles, slots) {
  if (!Array.isArray(roles) || roles.length === 0 || roles.some(r => typeof r !== 'string' || !r) || new Set(roles).size !== roles.length) {
    throw new TypeError('roles must be a nonempty array of unique names');
  }
  if (!Array.isArray(slots) || slots.length > MAX_SLOTS) throw new TypeError('inventory must have at most eight slots');
  const ids = new Set();
  let total = 0n;
  for (const slot of slots) {
    if (!slot || typeof slot.id !== 'string' || !slot.id || ids.has(slot.id)) throw new TypeError('slot ids must be unique nonempty strings');
    ids.add(slot.id);
    if (!roles.includes(slot.role)) throw new TypeError('unknown role');
    total = checkedAdd(total, uint(slot.quote, 'quote'));
    uint(slot.minQuote, 'minQuote');
    if (!Array.isArray(slot.thresholds) || slot.thresholds.length !== roles.length || slot.thresholds.some(t => !Number.isInteger(t) || t < 0 || t > MAX_SLOTS)) {
      throw new TypeError('thresholds must contain one bounded integer per role');
    }
  }
}

function aggregate(roles, slots) {
  const counts = roles.map(role => slots.filter(slot => slot.role === role).length);
  const quote = slots.reduce((sum, slot) => checkedAdd(sum, slot.quote), 0n);
  return { counts, quote };
}

/** Simultaneous removals until stable; each seat counts itself. */
export function clearInventory(roles, slots) {
  validate(roles, slots);
  let current = slots.slice();
  const passes = [];
  for (;;) {
    const { counts, quote } = aggregate(roles, current);
    const decisions = current.map(slot => ({
      id: slot.id,
      keep: slot.thresholds.every((threshold, i) => counts[i] >= threshold) && quote >= slot.minQuote,
    }));
    passes.push({ counts, quote, decisions });
    const next = current.filter((_, i) => decisions[i].keep);
    if (next.length === current.length) return { accepted: next.map(slot => slot.id), passes };
    current = next;
  }
}

/** Apply public final-cohort criteria; never searches for another coalition. */
export function checkExternalCriteria(roles, slots, accepted, criteria) {
  validate(roles, slots);
  if (!Array.isArray(accepted) || new Set(accepted).size !== accepted.length || accepted.some(id => !slots.some(slot => slot.id === id))) {
    throw new TypeError('accepted must identify unique inventory slots');
  }
  if (!criteria || !Array.isArray(criteria.roleMinima) || criteria.roleMinima.length !== roles.length || criteria.roleMinima.some(n => !Number.isInteger(n) || n < 0 || n > MAX_SLOTS)) throw new TypeError('invalid role minima');
  if (!Number.isInteger(criteria.minSeats) || criteria.minSeats < 0 || criteria.minSeats > MAX_SLOTS) throw new TypeError('invalid minimum seats');
  uint(criteria.minQuote, 'minimum quote');
  uint(criteria.availableReserve, 'available reserve');
  uint(criteria.requiredReserve, 'required reserve');
  const selected = new Set(accepted);
  const { counts, quote } = aggregate(roles, slots.filter(slot => selected.has(slot.id)));
  return {
    roleMinima: criteria.roleMinima.every((min, i) => counts[i] >= min),
    quoteFloor: quote >= criteria.minQuote,
    privacyMinimum: accepted.length >= criteria.minSeats,
    reserve: criteria.availableReserve >= criteria.requiredReserve,
  };
}
