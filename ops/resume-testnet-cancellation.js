// Resume the synthetic Testnet cancellation from the encrypted local vault.
import {readFile,writeFile} from 'node:fs/promises';import {homedir} from 'node:os';import {join} from 'node:path';import * as age from 'age-encryption';import {JsonRpcProvider,Wallet,Contract} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {reclaim} from '../packages/sdk/src/protocol.js';import {funding,tree} from '../packages/sdk/src/notes.js';import {proveLocal} from '../packages/sdk/src/local-prover.js';
const p=new JsonRpcProvider(process.env.CONVENE_TESTNET_RPC??'http://127.0.0.1:18549',97,{staticNetwork:true,cacheTimeout:-1});
if(await p.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
const dir=join(homedir(),'.local/state/convene-97'),dec=new age.Decrypter();dec.addIdentity(await readFile(join(dir,'local.identity'),'utf8'));
const vault=JSON.parse(await dec.decrypt(await readFile(join(dir,'roles.age')),'text')),raw=JSON.parse(await dec.decrypt(await readFile(join(dir,'cancellation-note.age')),'text'));
for(const k of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])raw[k]=BigInt(raw[k]);
if(vault.chainId!==97)throw Error('Wrong vault');
const signer=new Wallet(vault.wallets.find(x=>x.role==='deployer').privateKey,p),path='evidence/deployments/testnet-cancellation.json',evidence=JSON.parse(await readFile(path));
if(evidence.chainId!==97||BigInt(evidence.policy)!==raw.policy||evidence.completed)throw Error('Evidence mismatch');
const round=new Contract(evidence.launcher,abi,signer),config=await round.config(),root=await round.fundingRoot(0),count=await round.deposited(0);
if(await round.policy()!==raw.policy||count>16n)throw Error('Round mismatch');
const deposits=await Promise.all(Array.from({length:Number(count)},(_,i)=>round.deposits(0,i)));
if(tree(deposits).root!==root||!deposits.includes(funding(raw).leaf))throw Error('Funding inventory mismatch');
const deadline=await round.deadline();console.log('Waiting for cancellation deadline',String(deadline));
while(BigInt((await p.getBlock('latest')).timestamp)<deadline)await new Promise(resolve=>setTimeout(resolve,4000));
async function confirmed(name,tx){const row={name,hash:tx.hash,state:'submitted'};evidence.transactions.push(row);await writeFile(path,JSON.stringify(evidence,null,2)+'\n');const receipt=await tx.wait(2,120000);if(!receipt||receipt.status!==1)throw Error('Transaction failed');Object.assign(row,{state:'confirmed',block:receipt.blockNumber,blockHash:receipt.blockHash,gasUsed:String(receipt.gasUsed)});await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log(name,tx.hash);return receipt;}
if(await round.phase()!==5n)await confirmed('permissionless cancellation',await round.cancelExpired());
const latest=await p.getBlock('latest'),expiry=BigInt(latest.timestamp+3600),params=reclaim({policy:raw.policy,roots:[root],deposits:[deposits],unit:config.unit},raw,signer.address,expiry);
const proof=await proveLocal('reclaim',params),before=await p.getBalance(evidence.launcher);
await confirmed('recover unenrolled funding',await round.reclaim(proof));
const after=await p.getBalance(evidence.launcher,'latest');
if(before-after!==config.unit||await round.principal(0)!==0n)throw Error('Refund accounting mismatch');
evidence.refundWei=String(config.unit);evidence.completed=true;await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log('Confirmed cancellation and exact synthetic refund');p.destroy();
