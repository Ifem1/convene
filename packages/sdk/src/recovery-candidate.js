import {F,funding,rights,tree} from './notes.js';
import {outcomeLeaves} from './protocol.js';

// Inspect only a complete, independently authenticated round snapshot. This
// does not query whether a particular marker is spent and cannot establish a
// current entitlement: state can change after the snapshot was read.
export function recoveryCandidate(snapshot,note){
 if(!snapshot||snapshot.policy!==note?.policy||![0,1].includes(note.bucket)||
    !Array.isArray(snapshot.deposits)||snapshot.deposits.length!==2||!Array.isArray(snapshot.roots)||snapshot.roots.length!==2||
    !Array.isArray(snapshot.seats)||!Array.isArray(snapshot.credits)||
    snapshot.seats.length>8||snapshot.credits.length>8||!Number.isInteger(snapshot.mask)||snapshot.mask<0||snapshot.mask>=(1<<snapshot.seats.length)||
    !Number.isInteger(snapshot.phase)||snapshot.phase<0||snapshot.phase>5||
    typeof snapshot.timestamp!=='bigint'||typeof snapshot.cutoff!=='bigint')throw Error('Invalid recovery snapshot');
 const allLeaves=new Set();
 for(let bucket=0;bucket<2;bucket++){
  const leaves=snapshot.deposits[bucket],root=snapshot.roots[bucket];
  if(!Array.isArray(leaves)||leaves.length>16||typeof root!=='bigint'||
     (leaves.length?tree(leaves).root:0n)!==root)throw Error('Incomplete funding inventory');
  for(const leaf of leaves){if(typeof leaf!=='bigint'||leaf===0n||allLeaves.has(leaf))throw Error('Ambiguous funding inventory');allLeaves.add(leaf);}
 }
 const allOutputs=new Set();
 for(const item of [...snapshot.seats,...snapshot.credits]){
  if(!item||![0,1].includes(item.bucket)||typeof item.output!=='bigint'||item.output<=0n||item.output>=F||allOutputs.has(item.output))throw Error('Invalid entitlement inventory');
  allOutputs.add(item.output);
 }
 const deposits=snapshot.deposits[note.bucket];
 const leaf=funding(note).leaf,matches=deposits.filter(x=>x===leaf).length;
 if(matches>1)throw Error('Ambiguous funding inventory');
 if(matches===0)return {method:'not-deposited',spent:'unknown'};
 const {output,refund}=rights(note);
 const seats=snapshot.seats.map((seat,index)=>({seat,index})).filter(({seat})=>seat.bucket===note.bucket&&seat.output===output);
 const credits=snapshot.credits.filter(credit=>credit.bucket===note.bucket&&credit.output===refund);
 if(seats.length>1||credits.length>1||(seats.length&&credits.length))throw Error('Ambiguous entitlement inventory');
 if(!seats.length&&!credits.length){
  return {method:snapshot.phase===5||snapshot.timestamp>=snapshot.cutoff?'unused':'wait',spent:'unknown'};
 }
 if(snapshot.phase<4)return {method:'wait',spent:'unknown'};
 // Confirm the complete onchain terminal outcome before selecting a branch.
 outcomeLeaves(snapshot);
 if(credits.length)return {method:'departed',spent:'unknown'};
 return {method:snapshot.phase===4&&(snapshot.mask&(1<<seats[0].index))?'allocation':'refund',spent:'unknown'};
}
