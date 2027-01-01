// Public RPC mempools are incomplete and may disagree. This check can reject
// observed conflicts, but cannot prove that no unseen transaction exists.
import {getAddress} from 'ethers';
const hex=x=>typeof x==='string'&&/^0x(0|[1-9a-f][0-9a-f]*)$/i.test(x);
export function reconcileNonce({hash,from,nonce},observations){
 if(!/^0x[0-9a-f]{64}$/i.test(hash)||!Number.isSafeInteger(nonce)||nonce<0||!Array.isArray(observations)||observations.length!==2)throw Error('Invalid nonce observation');
 const sender=getAddress(from),parsed=observations.map(row=>{
  if(!row||!hex(row.latest)||!hex(row.pending))throw Error('Invalid nonce observation');
  const latest=BigInt(row.latest),pending=BigInt(row.pending);if(pending<latest)throw Error('Invalid nonce observation');
  if(row.transaction!==null){const tx=row.transaction;if(!tx||typeof tx.hash!=='string'||tx.hash.toLowerCase()!==hash.toLowerCase()||getAddress(tx.from)!==sender||!hex(tx.nonce)||BigInt(tx.nonce)!==BigInt(nonce))throw Error('Conflicting nonce transaction');}
  return {latest,pending,found:row.transaction!==null};
 });
 if(parsed[0].latest!==parsed[1].latest||parsed[0].pending!==parsed[1].pending||parsed.some(x=>x.latest!==BigInt(nonce)))throw Error('Nonce sources disagree or nonce changed');
 const pending=parsed[0].pending;
 if(pending===BigInt(nonce))return 'available';
 if(pending===BigInt(nonce)+1n&&parsed.every(x=>x.found))return 'exact-pending';
 throw Error('Unreconciled pending transaction');
}
