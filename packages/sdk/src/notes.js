import { poseidon2Hash } from '@zkpassport/poseidon2';
import { encryptBackup, decryptBackup } from './note-backup.js';

export const F = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
export function field(n, nonzero = true) {
  if (typeof n !== 'bigint' || n < (nonzero ? 1n : 0n) || n >= F) throw Error('Noncanonical field');
  return n;
}
export function h(a,b,c) {
  return poseidon2Hash([a,b,c].map(x => field(BigInt(x), false)));
}
export function randomField() {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    bytes[0] &= 63;
    const n = bytes.reduce((s, b) => 256n*s + BigInt(b), 0n);
    bytes.fill(0);
    if (n > 0n && n < F) return n;
  }
}
const keys = ['secret','blind','owner_key','terminal','salt','holder','refund_key'];
function validate(note) {
  if (Object.keys(note).sort().join() !== [...keys,'policy','bucket','thresholds','minimum'].sort().join()) throw Error('Unknown note format');
  field(note.policy);
  const secrets = keys.map(k => field(note[k]));
  if (new Set(secrets).size !== keys.length) throw Error('Secrets must be independent');
  if (![0,1].includes(note.bucket) || !Array.isArray(note.thresholds) || note.thresholds.length !== 4 ||
      !note.thresholds.every(x => Number.isInteger(x) && x >= 0 && x <= 8) ||
      typeof note.minimum !== 'bigint' || note.minimum < 0n || note.minimum >= 2n**128n) throw Error('Invalid terms');
  return note;
}
export function createNote(policy, bucket, thresholds, minimum) {
  return validate({policy,bucket,thresholds:[...thresholds],minimum,...Object.fromEntries(keys.map(k => [k,randomField()]))});
}
export async function backupNote(note,password) {
  const data = new TextEncoder().encode(JSON.stringify(validate(note),(_,x)=>typeof x === 'bigint'?String(x):x));
  try { return await encryptBackup(data,password); } finally { data.fill(0); }
}
export async function restoreNote(envelope,password,expectedPolicy) {
  const bytes = await decryptBackup(envelope,password);
  try {
    const note = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    for (const k of [...keys,'minimum','policy']) {
      if (typeof note[k] !== 'string' || !/^(0|[1-9][0-9]{0,76})$/.test(note[k])) throw Error('Invalid note encoding');
      note[k] = BigInt(note[k]);
    }
    if (note.policy !== field(expectedPolicy)) throw Error('Wrong round');
    return validate(note);
  } finally { bytes.fill(0); }
}
export function funding(note) {
  const {policy,bucket,secret,blind} = validate(note);
  const domain=h(2,policy,bucket), key=h(3,secret,blind);
  return {leaf:h(4,domain,key), marker:h(5,domain,key)};
}
export function condition(note,slot) {
  const {policy,thresholds,minimum,salt}=validate(note);
  if (!Number.isInteger(slot) || slot<0 || slot>=8) throw Error('Invalid slot');
  const packed=thresholds.reduce((s,x)=>16*s+x,0);
  return h(6,h(policy,slot,salt),h(7,packed,minimum));
}
export function rights(note) {
  const {policy,owner_key,terminal,refund_key}=validate(note);
  const owner=h(8,policy,owner_key);
  return {owner,output:h(9,owner,terminal),refund:h(9,owner,refund_key)};
}
export function tree(leaves,index=0) {
  if (!Array.isArray(leaves) || leaves.length>16 || !Number.isInteger(index) || index<0 || index>=16) throw Error('Invalid tree');
  let row=Array.from({length:16},(_,i)=>i<leaves.length?field(leaves[i],false):0n);
  const path=[];
  for(let d=0;d<4;d++) {
    path.push(row[index^1]);
    row=Array.from({length:row.length/2},(_,i)=>h(1,row[2*i],row[2*i+1]));
    index>>=1;
  }
  return {root:row[0],path};
}
