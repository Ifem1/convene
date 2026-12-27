import {tree} from './notes.js';
import {credential} from './protocol.js';

// Issuer inputs contain only public commitments and roles. The issuer must
// distribute the complete returned leaf list; it is not an identity registry.
export function issuerSnapshot(policy,cutoff,entries){
 if(typeof cutoff!=='bigint'||cutoff<=0n||!Array.isArray(entries)||entries.length<1||entries.length>16)throw Error('Invalid issuer snapshot');
 const leaves=entries.map(entry=>{
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).sort().join()!=='expires,issuance,role'||typeof entry.issuance!=='string'||!/^[1-9][0-9]{0,76}$/.test(entry.issuance)||!Number.isInteger(entry.role)||entry.role<0||entry.role>3||typeof entry.expires!=='string'||!/^[1-9][0-9]{0,19}$/.test(entry.expires)||BigInt(entry.expires)<cutoff)throw Error('Invalid issuer entry');
  return credential(policy,BigInt(entry.issuance),entry.role,BigInt(entry.expires));
 });
 if(new Set(leaves).size!==leaves.length)throw Error('Duplicate issuer entry');
 return {leaves,root:tree(leaves).root};
}
