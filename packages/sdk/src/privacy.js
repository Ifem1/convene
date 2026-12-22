// A public class-size upper bound, not an anonymity-set measurement. It does
// not exclude spent notes or incorporate timing, wallet linkage, issuer
// knowledge, prior actions, output observations or adversarial information.
export function publicClassUpperBound(snapshot,action,bucket){
  if(!snapshot||![0,1].includes(bucket))throw Error('Invalid class');
  if(action==='enroll'||action==='unused'){
    if(!Array.isArray(snapshot.deposits?.[bucket]))throw Error('Incomplete funding snapshot');
    return snapshot.deposits[bucket].length;
  }
  if(!['allocation','refund','departed'].includes(action)||![4,5].includes(snapshot.phase)||!Array.isArray(snapshot.seats)||!Array.isArray(snapshot.credits)||!Number.isSafeInteger(snapshot.mask)||snapshot.mask<0||snapshot.mask>=2**snapshot.seats.length)throw Error('Invalid outcome snapshot');
  const branch=action==='allocation'?1:0;
  const seats=snapshot.seats.filter((seat,index)=>seat.bucket===bucket&&Number(snapshot.phase===4&&Boolean(snapshot.mask&(1<<index)))===branch).length;
  const credits=branch===0?snapshot.credits.filter(credit=>credit.bucket===bucket).length:0;
  return seats+credits;
}
