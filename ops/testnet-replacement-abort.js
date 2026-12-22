// Synthetic BSC Testnet journey. All roles are controlled on one host.
// Encrypted notes are written to the restricted local vault before funding.
import {readFile,writeFile} from 'node:fs/promises';import {homedir} from 'node:os';import {join} from 'node:path';import * as age from 'age-encryption';import {JsonRpcProvider,Wallet,Contract,getAddress,keccak256} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {PORTAL,policyData,policyDomain,credential,enrollment,consent,decision,redeem} from '../packages/sdk/src/protocol.js';
import {createNote,funding,rights,h,tree,condition} from '../packages/sdk/src/notes.js';import {proveLocal} from '../packages/sdk/src/local-prover.js';
const p=new JsonRpcProvider(process.env.CONVENE_TESTNET_RPC??'http://127.0.0.1:18549',97,{staticNetwork:true,cacheTimeout:-1});
if(await p.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
const dir=join(homedir(),'.local/state/convene-97'),identity=await readFile(join(dir,'local.identity'),'utf8'),dec=new age.Decrypter();dec.addIdentity(identity);
const vault=JSON.parse(await dec.decrypt(await readFile(join(dir,'roles.age')),'text'));if(vault.chainId!==97)throw Error('Wrong vault');
const role=name=>new Wallet(vault.wallets.find(w=>w.role===name).privateKey,p),sender=role('deployer'),issuer=role('issuer'),actors=Array.from({length:4},(_,i)=>role('synthetic-'+i)),recipients=Array.from({length:4},(_,i)=>role('recipient-'+i).address);
const deployed=JSON.parse(await readFile('evidence/deployments/testnet-configuration.json')),records=JSON.parse(await readFile('evidence/deployments/testnet-contracts.json'));
const factory=getAddress(deployed.factory);if(keccak256(await p.getCode(factory))!==records.transactions.at(-1).runtimeHash||await p.getBalance(sender.address)<50000000000000000n)throw Error('Code or balance check failed');
const path='evidence/deployments/testnet-replacement-abort.json',evidence={chainId:97,scenario:'synthetic funded enrollment, consented replacement and missing-proof cancellation',sameHost:true,transactions:[]};
await writeFile(path,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
async function confirmed(name,tx){const row={name,hash:tx.hash,state:'submitted'};evidence.transactions.push(row);await writeFile(path,JSON.stringify(evidence,null,2)+'\n');const r=await tx.wait(2,120000);if(!r||r.status!==1)throw Error('Transaction failed');Object.assign(row,{state:'confirmed',block:r.blockNumber,blockHash:r.blockHash,gasUsed:String(r.gasUsed)});await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log(name,tx.hash);return r;}
for(const actor of actors)if(await p.getBalance(actor.address)<2000000000000000n)await confirmed('fund synthetic actor gas',await sender.sendTransaction({chainId:97,to:actor.address,value:2000000000000000n}));
const b=await p.getBlock('latest'),enrollmentAt=BigInt(b.timestamp+90),cutoff=BigInt(b.timestamp+360),unit=1000000000000000n;
const c={name:'Convene Replacement Abort Test',symbol:'CVR',meta:'ipfs://convene-test',salt:'0x'+(0x16ce92b).toString(16).padStart(64,'0'),issuer:issuer.address,legacy:'0x0000000000000000000000000000000000000000',trustee:'0x0000000000000000000000000000000000000000',unit,legacyUnit:0n,allocation:1000n*10n**18n,conversion:0n,floor:unit*3n,enrollment:enrollmentAt,cutoff,window:60,minima:[1,1,0,0],batch:3,authority:'0x'+'00'.repeat(32)};
const portal=new Contract(PORTAL,['function newLauncher(address,bytes) payable returns(address)','function getLauncher(address) view returns(address)'],sender),data=policyData(c),launcher=await portal.newLauncher.staticCall(factory,data),policy=policyDomain(launcher,c,sender.address),roles=[0,1,2,0],notes=roles.map(()=>createNote(policy,0,[0,0,0,0],0n));
notes[3].salt=notes[0].salt;
const encryptor=new age.Encrypter();encryptor.addRecipient(await age.identityToRecipient(identity));
for(let i=0;i<notes.length;i++)await writeFile(join(dir,'replacement-abort-note-'+i+'.age'),await encryptor.encrypt(JSON.stringify(notes[i],(_,x)=>typeof x==='bigint'?String(x):x)),{flag:'wx',mode:0o600});
evidence.launcher=launcher;evidence.policy=String(policy);evidence.enrollment=String(enrollmentAt);evidence.cutoff=String(cutoff);await writeFile(path,JSON.stringify(evidence,null,2)+'\n');
await confirmed('portal registers launcher',await portal.newLauncher(factory,data));if(getAddress(await portal.getLauncher(launcher))!==factory)throw Error('Registration mismatch');
const round=new Contract(launcher,abi,sender),expires=cutoff+3600n,credentials=notes.map((n,i)=>credential(policy,h(10,policy,n.holder),roles[i],expires)),issuerRoot=tree(credentials).root;
await confirmed('issuer publishes root',await round.connect(issuer).publishRoot(issuerRoot));
for(let i=0;i<4;i++)await confirmed('fund synthetic note',await round.connect(actors[i]).deposit(0,funding(notes[i]).leaf,{value:unit}));
const deposits=notes.map(n=>funding(n).leaf),fundingRoot=await round.fundingRoot(0);if(tree(deposits).root!==fundingRoot)throw Error('Funding root mismatch');
console.log('Waiting for enrollment window');while(BigInt((await p.getBlock('latest')).timestamp)<enrollmentAt)await new Promise(resolve=>setTimeout(resolve,4000));
const s={policy,launcher,cutoff,batch:3,unit,allocation:c.allocation,conversion:0n,legacyUnit:0n,legacy:c.legacy,token:c.legacy,roots:[fundingRoot,0n],deposits:[deposits,[]],issuerRoot,seats:[],credits:[]};
for(let i=0;i<3;i++){
 const params=enrollment(s,notes[i],roles[i],expires,credentials),proof=await proveLocal('enroll',params);
 await confirmed('proof-bound enrollment',await round.enroll(proof));
 s.seats.push({role:roles[i],bucket:0,revision:0,condition:params.condition,...rights(notes[i])});
}
const next=enrollment(s,notes[3],roles[3],expires,credentials,0),nextProof=await proveLocal('enroll',next),authorization=consent(s,notes[0],0,next,cutoff-1n),authorizationProof=await proveLocal('consent',authorization);
await confirmed('consented replacement',await round.substitute(nextProof,authorizationProof));
s.credits.push({bucket:0,output:authorization.refund});s.seats[0]={role:0,bucket:0,revision:1,condition:next.condition,...rights(notes[3])};
console.log('Waiting for cutoff');while(BigInt((await p.getBlock('latest')).timestamp)<cutoff)await new Promise(resolve=>setTimeout(resolve,4000));
await confirmed('freeze complete inventory',await round.freeze());
Object.assign(s,{frozen:await round.frozen(),mask:Number(await round.mask()),pass:Number(await round.pass()),answered:Number(await round.answered())});
for(const [slot,i] of [[0,3],[1,1]]){
 const proof=await proveLocal('decision',decision(s,notes[i],slot));await confirmed('submit exact decision',await round.submitDecision(proof));s.answered=Number(await round.answered());
}
const deadline=await round.deadline();console.log('Waiting for withheld-proof deadline');while(BigInt((await p.getBlock('latest')).timestamp)<deadline)await new Promise(resolve=>setTimeout(resolve,4000));
await confirmed('cancel missing-proof round',await round.cancelExpired());Object.assign(s,{phase:Number(await round.phase()),outcome:await round.outcome()});
if(s.phase!==5)throw Error('Cancellation mismatch');
for(const [index,note,replaced] of [[0,notes[3],false],[1,notes[1],false],[2,notes[2],false],[3,notes[0],true]]){
 const params=redeem(s,note,recipients[index],expires,replaced),proof=await proveLocal('redeem',params),before=await p.getBalance(recipients[index]);
 const tx=await round.redeem(proof),receipt=await confirmed('private refund proof',tx),after=await p.getBalance(recipients[index],receipt.blockNumber);
 if(after-before!==unit)throw Error('Recipient balance mismatch');
}
if(await round.principal(0)!==0n||await p.getBalance(launcher)!==0n)throw Error('Escrow not reconciled');
evidence.completed=true;evidence.totalDepositedWei=String(unit*4n);evidence.totalRefundedWei=String(unit*4n);evidence.frozen=String(s.frozen);evidence.outcome=String(s.outcome);await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log('Confirmed replacement, missing-proof cancellation and four refunds');p.destroy();
