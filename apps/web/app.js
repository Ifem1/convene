import { clearInventory } from './clearing.js';

// This sample contains synthetic conditions only. No inputs are sent anywhere.
const roles = ['liquidity', 'builder', 'community'];
const seat = (id, role, thresholds) => ({ id, role, thresholds, quote: 1n, minQuote: 0n });
const input = document.querySelector('#second-lp');
const title = document.querySelector('#result-title');
const detail = document.querySelector('#result-detail');
function render() {
  const slots = [seat('Liquidity A', 'liquidity', [0, 1, 0]), ...(input.checked ? [seat('Liquidity B', 'liquidity', [0, 1, 0])] : []), seat('Builder', 'builder', [2, 0, 0]), seat('Community', 'community', [0, 1, 0])];
  const result = clearInventory(roles, slots);
  title.textContent = result.accepted.length ? `${result.accepted.length} of ${slots.length} seats remain` : 'No seats remain';
  const removals = result.passes.filter(pass => pass.decisions.some(decision => !decision.keep));
  detail.textContent = removals.length ? `${removals.length} removal ${removals.length === 1 ? 'pass' : 'passes'} before the group stabilizes.` : 'Every condition is met; the group is stable.';
}
input.addEventListener('change', render);
render();
