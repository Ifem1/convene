// Public chain consistency for a single locked run. Callers must authenticate
// and preserve both complete journals and the signer policy. This does not
// detect omitted outside transactions or prove RPC independence/finality.
import {lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
const GENESIS='0x6d3c66c5357ec91d5c43af47e234a939b22557cbb552dc45bebbceeed90fbe34';
const quantity=x=>typeof x==='string'&&/^0x(0|[1-9a-f][0-9a-f]*)$/i.test(x);
const hash=x=>typeof x==='string'&&/^0x[0-9a-f]{64}$/i.test(x);
export async function checkJournalHistory({providers,journals,candidateHash,confirmations=12}){
 if(!Array.isArray(providers)||providers.length!==2||!providers[0]||!providers[1]||providers[0]===providers[1]||
    !Array.isArray(journals)||journals.length!==2||!Number.isSafeInteger(confirmations)||confirmations<1||
    (candidateHash!==undefined&&!hash(candidateHash)))throw Error('Invalid history configuration');
 const entries=journals.flatMap(j=>{if(!j||j.chainId!==97||!Array.isArray(j.transactions))throw Error('Invalid history journal');return j.transactions;});
 if(entries.length>512||entries.some(e=>!e||!hash(e.hash)||!['prepared','confirmed','reverted'].includes(e.state))||new Set(entries.map(e=>e.hash.toLowerCase())).size!==entries.length)throw Error('Invalid history journal');
 if(entries.some(e=>e.state==='reverted'))throw Error('Reverted transaction requires reconciliation');
 const prepared=entries.filter(e=>e.state==='prepared');
 if(prepared.length>1||(prepared.length===1&&(!candidateHash||prepared[0].hash.toLowerCase()!==candidateHash.toLowerCase())))throw Error('Unresolved transaction in another journal');
 const identities=await Promise.all(providers.map(async p=>{
  const [chain,genesis,head]=await Promise.all([p.send('eth_chainId',[]),p.send('eth_getBlockByNumber',['0x0',false]),p.send('eth_blockNumber',[])]);
  if(chain!=='0x61'||genesis?.hash!==GENESIS||!quantity(head))throw Error('Wrong history chain');return BigInt(head);
 }));
 const head=identities[0]<identities[1]?identities[0]:identities[1];if(head<BigInt(confirmations))throw Error('History head too low');
 const anchor=head-BigInt(confirmations)+1n,tag='0x'+anchor.toString(16);
 if(anchor>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Invalid history height');
 const anchors=await Promise.all(providers.map(p=>p.send('eth_getBlockByNumber',[tag,false])));
 if(!hash(anchors[0]?.hash)||anchors[0].hash!==anchors[1]?.hash)throw Error('History sources disagree');
 await Promise.all(entries.filter(e=>e.state==='confirmed').map(async e=>{
  if(!Number.isSafeInteger(e.block)||e.block<0||!hash(e.blockHash)||BigInt(e.block)>anchor)throw Error('Unconfirmed history entry');
  const blockTag='0x'+BigInt(e.block).toString(16);
  const results=await Promise.all(providers.map(async p=>{
   const [receipt,block]=await Promise.all([p.send('eth_getTransactionReceipt',[e.hash]),p.send('eth_getBlockByNumber',[blockTag,false])]);
   if(!receipt||receipt.transactionHash?.toLowerCase()!==e.hash.toLowerCase()||receipt.blockHash!==e.blockHash||receipt.status!=='0x1'||!quantity(receipt.blockNumber)||BigInt(receipt.blockNumber)!==BigInt(e.block)||block?.hash!==e.blockHash)throw Error('History receipt changed');
   return {transactionHash:receipt.transactionHash.toLowerCase(),blockHash:receipt.blockHash,blockNumber:receipt.blockNumber,status:receipt.status};
  }));
  if(JSON.stringify(results[0])!==JSON.stringify(results[1]))throw Error('History receipt sources disagree');
 }));
 const after=await Promise.all(providers.map(async p=>({chain:await p.send('eth_chainId',[]),block:await p.send('eth_getBlockByNumber',[tag,false])})));
 if(after.some(x=>x.chain!=='0x61'||x.block?.hash!==anchors[0].hash))throw Error('History anchor changed');
 return {anchorBlock:Number(anchor),anchorHash:anchors[0].hash,confirmed:entries.filter(e=>e.state==='confirmed').length,prepared:prepared.length};
}

// The caller must hold the shared run lock for the entire check and dispatch.
// File permissions do not prove journal completeness or protect against a
// compromised process running as the same operating-system user.
export function createJournalHistoryChecker({runDir,providers,confirmations=12}){
 if(typeof runDir!=='string'||!runDir)throw Error('Invalid history directory');
 return async candidateHash=>{
  const root=await lstat(runDir);if(!root.isDirectory()||root.uid!==process.getuid()||(root.mode&0o077))throw Error('Unsafe history directory');
  const journals=await Promise.all(['journey-journal.json','recovery-journal.json'].map(async name=>{
   const path=join(runDir,name),info=await lstat(path);
   if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077)||info.size>4_000_000)throw Error('Unsafe history file');
   return JSON.parse(await readFile(path,'utf8'));
  }));
  return checkJournalHistory({providers,journals,candidateHash,confirmations});
 };
}
