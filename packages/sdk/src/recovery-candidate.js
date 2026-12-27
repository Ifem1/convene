import {funding,rights,tree} from './notes.js';
import {outcomeLeaves} from './protocol.js';

// Inspect only a complete, independently authenticated round snapshot. This
// does not query whether a particular marker is spent and cannot establish a
// current entitlement: state can change after the snapshot was read.
export function recoveryCandidate(snapshot,note){
 if(!snapshot||snapshot.policy!==note?.policy||![0,1].includes(note.bucket)||
    !Array.isArray(snapshot.deposits)||!Array.isArray(snapshot.roots)||
    !Array.isArray(snapshot.seats)||!Array.isArray(snapshot.credits)||
    !Number.isInteger(snapshot.phase)||snapshot.phase<0||snapshot.phase>5||
    typeof snapshot.timestamp!=='bigint'||typeof snapshot.cutoff!=='bigint')throw Error('Invalid recovery snapshot');
 const deposits=snapshot.deposits[note.bucket],root=snapshot.roots[note.bucket];
 if(!Array.isArray(deposits)||deposits.length>16||typeof root!=='bigint'||
    (deposits.length?tree(deposits).root:0n)!==root)throw Error('Incomplete funding inventory');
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
