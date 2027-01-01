// Conservative cap for a single locked run. The caller must supply every
// signed transaction from every relevant journal and prevent other signers or
// processes from spending these funds. This is not balance reconciliation.
import {Transaction,getAddress} from 'ethers';
import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as age from 'age-encryption';
function uint(value){if(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value))throw Error('Invalid budget');const n=BigInt(value);if(n>=2n**256n)throw Error('Invalid budget');return n;}
function parse(raw){
 if(typeof raw!=='string'||raw.length>2_000_000||!/^0x(?:[0-9a-fA-F]{2})+$/.test(raw))throw Error('Invalid budget transaction');
 const tx=Transaction.from(raw);
 if(!tx.isSigned()||tx.chainId!==97n||tx.type!==0||tx.to===null||tx.gasPrice===null||tx.gasPrice<=0n||tx.gasLimit<=0n||tx.serialized.toLowerCase()!==raw.toLowerCase())throw Error('Invalid budget transaction');
 return tx;
}
export function assessTransactionBudget(candidateRaw,journaledRaw,policy){
 if(!policy||policy.chainId!==97||!Array.isArray(policy.senders)||!policy.senders.length||!Array.isArray(journaledRaw))throw Error('Invalid budget');
 const totalCap=uint(policy.totalMaximumCostWei),caps=new Map();
 for(const item of policy.senders){const address=getAddress(item.address);if(caps.has(address))throw Error('Duplicate budget sender');caps.set(address,uint(item.maximumCostWei));}
 const candidate=parse(candidateRaw),hashes=new Set(),nonces=new Set(),totals=new Map();let total=0n,found=false;
 const charge=tx=>{
  if(hashes.has(tx.hash))throw Error('Duplicate budget transaction');
  const nonce=tx.from+':'+tx.nonce;if(nonces.has(nonce))throw Error('Conflicting budget nonce');
  if(!caps.has(tx.from))throw Error('Sender outside budget');
  hashes.add(tx.hash);nonces.add(nonce);const cost=tx.value+tx.gasLimit*tx.gasPrice;total+=cost;totals.set(tx.from,(totals.get(tx.from)??0n)+cost);
  if(tx.hash===candidate.hash){if(tx.serialized!==candidate.serialized)throw Error('Budget candidate mismatch');found=true;}
 };
 for(const raw of journaledRaw)charge(parse(raw));if(!found)charge(candidate);
 if(total>totalCap||[...totals].some(([sender,value])=>value>caps.get(sender)))throw Error('Transaction budget exceeded');
 return {totalMaximumCostWei:total,bySender:totals};
}

// Both journals must already exist, including an empty recovery journal, and
// one run lock must cover every reader/writer. The caller is responsible for
// preserving the policy, journals, files and lock across restarts.
export function createJournalBudgetChecker({runDir,journalNames,identity,policy}){
 if(typeof runDir!=='string'||!runDir||typeof identity!=='string'||!identity||!Array.isArray(journalNames)||journalNames.length!==2||
    journalNames.some(name=>!['journey-journal.json','recovery-journal.json'].includes(name))||new Set(journalNames).size!==journalNames.length)throw Error('Invalid budget journals');
 const names=[...journalNames],lockedPolicy=structuredClone(policy);
 async function privateFile(path){const info=await lstat(path);if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077)||info.size>4_000_000)throw Error('Unsafe budget file');return readFile(path);}
 return async candidate=>{
  const root=await lstat(runDir);if(!root.isDirectory()||root.uid!==process.getuid()||(root.mode&0o077))throw Error('Unsafe budget directory');
  const raw=[],decryptor=new age.Decrypter();decryptor.addIdentity(identity);
  for(const name of names){
   const journal=JSON.parse(await privateFile(join(runDir,name)));
   if(journal.chainId!==97||!Array.isArray(journal.transactions)||journal.transactions.length>512)throw Error('Invalid budget journal');
   for(const entry of journal.transactions){
    if(!entry||!/^0x[0-9a-f]{64}$/.test(entry.hash)||entry.file!=='signed-'+entry.hash.slice(2)+'.age'||!['prepared','confirmed','reverted'].includes(entry.state))throw Error('Invalid budget journal');
    const transaction=await decryptor.decrypt(await privateFile(join(runDir,entry.file)),'text');
    if(parse(transaction).hash!==entry.hash)throw Error('Budget journal mismatch');raw.push(transaction);
   }
  }
  return assessTransactionBudget(candidate,raw,lockedPolicy);
 };
}
