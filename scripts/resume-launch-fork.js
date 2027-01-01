// Synthetic fork-only restart helper. All notes, keys, signed transactions
// and the per-step allowlist remain in the private local test directory.
import {readFile,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet,Contract,Interface,getAddress} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {readRound} from '../packages/sdk/src/snapshot.js';
import {acquireRunLock,loadEncryptedJson} from '../ops/lib/durable-dispatch.js';
import {JournaledJourney} from '../ops/lib/journaled-journey.js';
import {syntheticAuthorizer} from '../ops/lib/synthetic-authorization.js';
import {createJournalBudgetChecker} from '../ops/lib/transaction-budget.js';

async function privateFile(path){const s=await lstat(path);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('Unsafe private file');return readFile(path);}
async function main(){
 const dir=resolve(process.argv[2]??''),url=process.env.CONVENE_ANVIL_RPC;
 if(process.argv.length!==3||!url||!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(url))throw Error('Expected local fork');
 const status=await lstat(dir);if(!status.isDirectory()||status.uid!==process.getuid()||(status.mode&0o077))throw Error('Unsafe private directory');
 const release=await acquireRunLock(join(dir,'run.lock')),p=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1});p.pollingInterval=250;
 try{
  const info=await p.send('anvil_nodeInfo',[]);
  if(await p.send('eth_chainId',[])!=='0x61'||Number(info?.environment?.chainId)!==97||!info?.forkConfig?.forkUrl)throw Error('Expected chain-97 fork');
  const identity=(await privateFile(join(dir,'identity'))).toString('utf8'),recipient=await age.identityToRecipient(identity);
  await privateFile(join(dir,'material.age'));await privateFile(join(dir,'launch-allowlist.age'));
  const material=await loadEncryptedJson(join(dir,'material.age'),identity),saved=await loadEncryptedJson(join(dir,'launch-allowlist.age'),identity);
  if(material.version!==1||material.chainId!==97||!material.budgetPolicy||!Array.isArray(saved)||new Set(saved.map(row=>row[0])).size!==saved.length)throw Error('Invalid saved material');
  const wallet=new Wallet(material.signerKey,p),allowed=new Map(saved),pins=JSON.parse((await privateFile(join(dir,'manifest.json'))).toString('utf8'));
  if(pins.chainId!==97)throw Error('Wrong manifest chain');
  const journalPath=join(dir,'journey-journal.json'),journal=JSON.parse((await privateFile(journalPath)).toString('utf8'));
  const last=journal.transactions.at(-1);if(last?.label!=='launch'||last.state!=='prepared')throw Error('No prepared launch');
  const tx=allowed.get('launch'),iface=new Interface(abi),decoded=tx&&iface.parseTransaction({data:tx.data});
  if(!tx||getAddress(tx.from)!==wallet.address||getAddress(tx.to)!==getAddress(pins.launcher)||BigInt(tx.value)!==0n||
     !decoded||decoded.name!=='executeLaunch'||decoded.args[0]!==BigInt(pins.policy)||decoded.args[2]!==255n)throw Error('Invalid launch intent');
  const snapshot=await readRound(p,abi,pins.launcher,pins,1),round=new Contract(snapshot.launcher,abi,p);
  if(snapshot.policy!==decoded.args[0]||snapshot.frozen!==decoded.args[1]||BigInt(snapshot.mask)!==decoded.args[2]||![3,4].includes(snapshot.phase))throw Error('Launch state changed');
  if(snapshot.phase===3&&!await p.getTransactionReceipt(last.hash)){
   await p.call({from:wallet.address,to:snapshot.launcher,data:tx.data,value:0n});
  }
  const notes=material.entries.map(entry=>{
   const note={...entry.note};for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum']){
    if(typeof note[key]!=='string'||!/^(0|[1-9][0-9]{0,76})$/.test(note[key]))throw Error('Invalid note');note[key]=BigInt(note[key]);
   }return note;
  });
  const semantic=syntheticAuthorizer({factory:pins.factory,launcher:pins.launcher,creator:wallet.address,config:material.config,notes,expiry:BigInt(material.expiry),frozen:snapshot.frozen});
  const authorize=(label,item)=>{const expected=allowed.get(label);if(!expected||item.chainId!==97||item.from!==expected.from||item.to!==expected.to||item.data!==expected.data||item.value!==expected.value)throw Error('Unauthorized synthetic intent');semantic(label,item);};
  const checkBudget=createJournalBudgetChecker({runDir:dir,journalNames:['journey-journal.json','recovery-journal.json'],identity,policy:material.budgetPolicy});
  const journey=new JournaledJourney({provider:p,identity,recipient,runDir:dir,journalPath,journal,authorize,checkBudget,confirmations:1,gasLimitCap:12000000n});
  const receipt=await journey.step('launch',wallet,async()=>{throw Error('Launch intent must already exist');});
  if(receipt.hash!==last.hash||await round.phase()!==4n)throw Error('Launch resume failed');
  console.log(JSON.stringify({resumed:true,launchHashMatched:true,broadcastToPublicChain:false}));
 }finally{p.destroy();await release();}
}
main().catch(()=>{console.error('Synthetic launch resume stopped. Preserve and reconcile the private journal before retrying.');process.exitCode=1;});
