// End-to-end recovery test on a local chain-97 Anvil fork only. Synthetic
// keys, notes and recipients remain in a private temporary directory and are
// erased after the test. This test never signs or broadcasts to public RPCs.
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet,Contract,getAddress,keccak256} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {PORTAL,policyData,policyDomain,credential,enrollment,consent,reclaim} from '../packages/sdk/src/protocol.js';
import {createNote,funding,rights,h,tree} from '../packages/sdk/src/notes.js';
import {proveLocal} from '../packages/sdk/src/local-prover.js';
import {saveEncryptedJson} from '../ops/lib/durable-dispatch.js';

const url=process.env.CONVENE_ANVIL_RPC;
if(!url||!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(url))throw Error('Expected local fork');
const p=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1});p.pollingInterval=250;
const root=resolve('.scratch');await mkdir(root,{recursive:true,mode:0o700});const dir=await mkdtemp(join(root,'recovery-fork-'));
let stage='fork validation';
try{
 const info=await p.send('anvil_nodeInfo',[]);
 if(await p.send('eth_chainId',[])!=='0x61'||Number(info?.environment?.chainId)!==97||!info?.forkConfig?.forkUrl)throw Error('Expected chain-97 fork');
 const deployment=JSON.parse(await readFile('evidence/deployments/testnet-configuration.json'));
 const prior=JSON.parse(await readFile('evidence/deployments/testnet-cancellation-manifest.json'));
 await Promise.all(Object.keys(prior.runtime).map(address=>p.getCode(address)));
 const sender=Wallet.createRandom().connect(p),issuer=Wallet.createRandom().connect(p),receivers=Array.from({length:7},()=>Wallet.createRandom().address);
 const setBalance=async(address)=>p.send('anvil_setBalance',[address,'0x8ac7230489e80000']);
 await Promise.all([sender.address,issuer.address,deployment.trustee].map(setBalance));
 await p.send('anvil_impersonateAccount',[deployment.trustee]);const trustee=await p.getSigner(deployment.trustee);
 const wbnb=new Contract(deployment.legacy,['function deposit() payable','function approve(address,uint256) returns(bool)','function balanceOf(address) view returns(uint256)'],sender);
 // Warm the fork's public state for synthetic recipients before a short-lived
 // public RPC prunes the fork block. No address belongs to an actual user.
 await Promise.all(receivers.flatMap(address=>[p.getBalance(address),wbnb.balanceOf(address)]));
 const b=await p.getBlock('latest'),unit=1000000000000000n,enrollmentAt=BigInt(b.timestamp+180),cutoff=BigInt(b.timestamp+900),expiry=cutoff+86400n;
 const config={name:'Convene Fork Recovery',symbol:'CFR',meta:'ipfs://synthetic-fork',salt:'0x'+(0x16ce92b).toString(16).padStart(64,'0'),issuer:issuer.address,
  legacy:deployment.legacy,trustee:deployment.trustee,unit,legacyUnit:unit,allocation:1000n*10n**18n,conversion:1000n*10n**18n,
  floor:3n*unit,enrollment:enrollmentAt,cutoff,window:300,minima:[0,0,0,0],batch:3,authority:'0x'+'00'.repeat(31)+'2a'};
 const portal=new Contract(PORTAL,['function newLauncher(address,bytes) payable returns(address)','function getLauncher(address) view returns(address)'],sender);
 stage='registration';const data=policyData(config),launcher=await portal.newLauncher.staticCall(deployment.factory,data),policy=policyDomain(launcher,config,sender.address);
 const roles=[0,0,0,0,3,3,3],notes=roles.map(role=>createNote(policy,role===3?1:0,[0,0,0,0],0n));notes[3].salt=notes[0].salt;
 const identity=await age.generateIdentity();await writeFile(join(dir,'identity'),identity,{mode:0o600,flag:'wx'});
 await saveEncryptedJson(join(dir,'material.age'),{version:1,chainId:97,signerKey:sender.privateKey,expiry:String(expiry),entries:notes.map((note,i)=>({note,recipient:receivers[i]}))},await age.identityToRecipient(identity));
 const registration=await (await portal.newLauncher(deployment.factory,data)).wait();
 if(!registration||registration.status!==1||getAddress(await portal.getLauncher(launcher))!==getAddress(deployment.factory))throw Error('Registration failed');
 const cloneHash=prior.runtime[prior.launcher];if(keccak256(await p.getCode(launcher))!==cloneHash)throw Error('Clone pin mismatch');
 const pins={...prior,launcher,policy:String(policy),creationBlock:registration.blockNumber,runtime:{...prior.runtime,[launcher]:cloneHash}};
 await writeFile(join(dir,'manifest.json'),JSON.stringify(pins),{mode:0o600,flag:'wx'});
 const round=new Contract(launcher,abi,sender),credentials=notes.map((n,i)=>credential(policy,h(10,policy,n.holder),roles[i],expiry)),issuerRoot=tree(credentials).root;
 const child=async(lost)=>{
  const env={...process.env,CONVENE_ANVIL_RPC:url};if(lost)env.CONVENE_FORK_LOST_ACK='1';else delete env.CONVENE_FORK_LOST_ACK;
  const proc=spawn(process.execPath,['ops/recover-fork.js',dir],{env,stdio:['ignore','pipe','ignore']});let output='';proc.stdout.on('data',chunk=>{output+=chunk;});
  const status=await new Promise((resolve,reject)=>{proc.once('error',reject);proc.once('exit',resolve);});return {status,output};
 };
 stage='funding';await (await round.connect(trustee).attestLegacy(config.authority)).wait();await (await round.connect(issuer).publishRoot(issuerRoot)).wait();
 await (await wbnb.deposit({value:3n*unit})).wait();await (await wbnb.approve(launcher,3n*unit)).wait();
 for(const note of notes)await (await round.deposit(note.bucket,funding(note).leaf,{value:note.bucket?0n:unit})).wait();
 const deposits=[notes.filter(n=>n.bucket===0).map(n=>funding(n).leaf),notes.filter(n=>n.bucket===1).map(n=>funding(n).leaf)];
 const roots=await Promise.all([round.fundingRoot(0),round.fundingRoot(1)]);
 if(roots.some((root,i)=>root!==tree(deposits[i]).root))throw Error('Funding root mismatch');
 await p.send('evm_setNextBlockTimestamp',[Number(enrollmentAt)]);await p.send('evm_mine',[]);
 const snapshot={policy,launcher,cutoff,batch:3,unit,allocation:config.allocation,conversion:config.conversion,legacyUnit:unit,legacy:config.legacy,token:zero(),roots,deposits,issuerRoot,seats:[],credits:[]};
 stage='proof enrollment and replacement';
 for(const i of [0,4]){
  const params=enrollment(snapshot,notes[i],roles[i],expiry,credentials);
  stage='enrollment proof';const proof=await proveLocal('enroll',params);
  stage=i===0?'native enrollment':'legacy enrollment';await (await round.enroll(proof)).wait();
  snapshot.seats.push({role:roles[i],bucket:notes[i].bucket,revision:0,condition:params.condition,...rights(notes[i])});
 }
 stage='replacement proof';const next=enrollment(snapshot,notes[3],roles[3],expiry,credentials,0),nextProof=await proveLocal('enroll',next);
 const authorization=consent(snapshot,notes[0],0,next,cutoff-1n),authorizationProof=await proveLocal('consent',authorization);
 stage='replacement transaction';await (await round.substitute(nextProof,authorizationProof)).wait();
 stage='deadline gate';await p.send('evm_mine',[]);const early=await child(false);
 if(early.status!==0||JSON.parse(early.output).status!=='waiting-for-deadline'||await round.phase()!==0n)throw Error('Premature cancellation was not blocked');
 stage='cancellation';await p.send('evm_setNextBlockTimestamp',[Number(cutoff)+config.window]);await p.send('evm_mine',[]);await p.send('evm_mine',[]);
 stage='lost acknowledgement';const first=await child(true);if(first.status===0)throw Error('Fault injection was not observed');
 const firstJournal=JSON.parse(await readFile(join(dir,'recovery-journal.json')));
 if(await round.phase()!==5n||firstJournal.transactions.length!==2||firstJournal.transactions[0].label!=='cancel'||firstJournal.transactions[0].state!=='confirmed'||firstJournal.transactions[1].state!=='prepared')throw Error('Missing prepared recovery');
 const firstHash=firstJournal.transactions[1].hash,firstReceipt=await p.waitForTransaction(firstHash,1,30000);
 if(!firstReceipt||firstReceipt.status!==1)throw Error('Synthetic first refund not mined');
 const externalPaid=process.env.CONVENE_FORK_EXTERNAL_PAID==='1';
 if(externalPaid){
  stage='external refund';const proof=await proveLocal('reclaim',reclaim(snapshot,notes[6],receivers[6],expiry));
  await (await round.reclaim(proof)).wait();
 }
 await p.send('evm_mine',[]);
 stage='resume all refunds';const resumed=await child(false);if(resumed.status!==0)throw Error('Recovery failed');
 if(externalPaid&&JSON.parse(resumed.output).observedPaid!==1)throw Error('Previously paid note was not recognized');
 const journal=JSON.parse(await readFile(join(dir,'recovery-journal.json')));
 const expectedTransactions=externalPaid?7:8;
 if(journal.transactions.length!==expectedTransactions||journal.transactions[1].hash!==firstHash||journal.transactions.some(x=>x.state!=='confirmed'))throw Error('Recovery journal mismatch');
 for(let i=0;i<receivers.length;i++){
  const balance=notes[i].bucket?await wbnb.balanceOf(receivers[i]):await p.getBalance(receivers[i]);
  if(balance!==unit)throw Error('Recipient delta mismatch');
 }
 if(await round.principal(0)!==0n||await round.principal(1)!==0n||await p.getBalance(launcher)!==0n||await wbnb.balanceOf(launcher)!==0n)throw Error('Escrow conservation mismatch');
 await p.send('evm_mine',[]);stage='idempotent restart';const again=await child(false);if(again.status!==0)throw Error('Restart failed');
 const reloaded=JSON.parse(await readFile(join(dir,'recovery-journal.json')));
 if(reloaded.transactions.length!==expectedTransactions||reloaded.transactions.some((x,i)=>x.hash!==journal.transactions[i].hash))throw Error('Restart changed transactions');
 await writeFile(externalPaid?'evidence/deployments/recovery-runner-external-paid-fork.json':'evidence/deployments/recovery-runner-cancellation-fork.json',JSON.stringify({chainId:97,environment:'local Anvil fork',forkBlock:info.forkConfig.forkBlockNumber,
  syntheticActorsSameHost:true,nativeDeposits:4,legacyDeposits:3,enrolledSeats:2,replacements:1,prematureCancellationBlocked:true,permissionlessCancellation:true,simulatedLostAcknowledgement:true,
  resumedExactFirstTransaction:true,refundsConfirmed:7,externalRefundRecognized:externalPaid,nativePrincipalWei:'0',legacyPrincipalWei:'0',idempotentRestart:true,
  matchedSnapshotAndPayments:true,comparisonSources:'two clients of the same fork; not independent',broadcastToPublicChain:false},null,2)+'\n');
 console.log('PASS: fork cancellation recovered seven synthetic native and legacy notes after an interrupted broadcast');
}catch(error){const detail=String(error.info?.error?.message??'');const reason=/missing trie node/i.test(detail)?'upstream fork state was pruned':(error.shortMessage??error.message);console.error('Synthetic fork test failed during '+stage+': '+reason);process.exitCode=1;}
finally{p.destroy();await rm(dir,{recursive:true,force:true});}
function zero(){return '0x0000000000000000000000000000000000000000';}
