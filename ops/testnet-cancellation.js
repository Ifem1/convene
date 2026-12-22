// Independent testnet-only cancellation and unenrolled-note recovery.
// Synthetic roles share one machine. Never run with real participant notes.
// The note is encrypted to the locally held vault identity before deposit.
import {readFile,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';import {join} from 'node:path';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet,Contract,keccak256,getAddress} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {PORTAL,policyData,policyDomain,credential,reclaim} from '../packages/sdk/src/protocol.js';
import {createNote,funding,h,tree} from '../packages/sdk/src/notes.js';
import {proveLocal} from '../packages/sdk/src/local-prover.js';

const rpc=process.env.CONVENE_TESTNET_RPC??'http://127.0.0.1:18549';
const provider=new JsonRpcProvider(rpc,97,{staticNetwork:true,cacheTimeout:-1});
const vaultDir=join(homedir(),'.local/state/convene-97'),identity=await readFile(join(vaultDir,'local.identity'),'utf8');
const dec=new age.Decrypter();dec.addIdentity(identity);
const vault=JSON.parse(await dec.decrypt(await readFile(join(vaultDir,'roles.age')),'text'));
if(vault.chainId!==97||await provider.send('eth_chainId',[])!=='0x61')throw Error('Wrong network');
const role=name=>new Wallet(vault.wallets.find(w=>w.role===name).privateKey,provider);
const deployer=role('deployer'),issuer=role('issuer');
const deployment=JSON.parse(await readFile('evidence/deployments/testnet-configuration.json'));
const records=JSON.parse(await readFile('evidence/deployments/testnet-contracts.json'));
const factory=getAddress(deployment.factory),expected=records.transactions.at(-1).runtimeHash;
if(keccak256(await provider.getCode(factory))!==expected)throw Error('Unexpected factory code');
const evidencePath='evidence/deployments/testnet-cancellation.json';
const evidence={chainId:97,scenario:'synthetic unenrolled funding and cancellation',transactions:[]};
const save=()=>writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
async function confirmed(name,tx){
 const row={name,hash:tx.hash,state:'submitted'};evidence.transactions.push(row);await save();
 const receipt=await tx.wait(2,120000);if(!receipt||receipt.status!==1)throw Error('Transaction failed');
 Object.assign(row,{state:'confirmed',block:receipt.blockNumber,blockHash:receipt.blockHash,gasUsed:String(receipt.gasUsed)});await save();console.log(name,tx.hash);return receipt;
}
if(await provider.getBalance(issuer.address)<2000000000000000n)await confirmed('fund synthetic issuer gas',await deployer.sendTransaction({chainId:97,to:issuer.address,value:2000000000000000n}));
const block=await provider.getBlock('latest'),enrollment=BigInt(block.timestamp+60),cutoff=BigInt(block.timestamp+120);
const c={name:'Convene Cancellation Test',symbol:'CVF',meta:'ipfs://convene-test',salt:'0x'+(0x16ce92b).toString(16).padStart(64,'0'),issuer:issuer.address,legacy:'0x0000000000000000000000000000000000000000',trustee:'0x0000000000000000000000000000000000000000',unit:1000000000000000n,legacyUnit:0n,allocation:1000n*10n**18n,conversion:0n,floor:3000000000000000n,enrollment,cutoff,window:60,minima:[1,1,0,0],batch:3,authority:'0x'+'00'.repeat(32)};
const portal=new Contract(PORTAL,['function newLauncher(address,bytes) payable returns(address)','function getLauncher(address) view returns(address)'],deployer);
const data=policyData(c),launcher=await portal.newLauncher.staticCall(factory,data);
const note=createNote(policyDomain(launcher,c,deployer.address),0,[0,1,0,0],0n);
const enc=new age.Encrypter();enc.addRecipient(await age.identityToRecipient(identity));
const noteData=JSON.stringify(note,(_,x)=>typeof x==='bigint'?String(x):x);
await writeFile(join(vaultDir,'cancellation-note.age'),await enc.encrypt(noteData),{flag:'wx',mode:0o600});
evidence.launcher=launcher;evidence.policy=String(note.policy);evidence.enrollment=String(enrollment);evidence.cutoff=String(cutoff);await save();
await confirmed('portal registers launcher',await portal.newLauncher(factory,data));
if(getAddress(await portal.getLauncher(launcher))!==factory)throw Error('Launcher registration mismatch');
const round=new Contract(launcher,abi,deployer),expiry=cutoff+3600n;
const leaf=credential(note.policy,h(10,note.policy,note.holder),0,expiry),root=tree([leaf]).root;
await confirmed('issuer publishes credential root',await round.connect(issuer).publishRoot(root));
const fundingLeaf=funding(note).leaf;
await confirmed('fund note',await round.deposit(0,fundingLeaf,{value:c.unit}));
const onchainRoot=await round.fundingRoot(0);if(onchainRoot!==tree([fundingLeaf]).root)throw Error('Funding root mismatch');
const snapshot={policy:note.policy,roots:[onchainRoot],deposits:[[fundingLeaf]],unit:c.unit};
const params=reclaim(snapshot,note,deployer.address,expiry);
const proof=await proveLocal('reclaim',params);
evidence.fundingRoot=String(onchainRoot);await save();
const cancellationDeadline=await round.deadline();
console.log('Waiting for cancellation deadline',String(cancellationDeadline));
while(BigInt((await provider.getBlock('latest')).timestamp)<cancellationDeadline)await new Promise(resolve=>setTimeout(resolve,4000));
await confirmed('permissionless cancellation',await round.cancelExpired());
const before=await provider.getBalance(deployer.address,'latest');
const receipt=await confirmed('recover unenrolled funding',await round.reclaim(proof));
const after=await provider.getBalance(deployer.address,'latest');
const recovered=after-before+receipt.gasUsed*receipt.gasPrice;
if(recovered!==c.unit||await round.principal(0)!==0n)throw Error('Refund accounting mismatch');
evidence.refundWei=String(recovered);evidence.completed=true;await save();
console.log('Confirmed cancellation and exact synthetic refund');provider.destroy();
