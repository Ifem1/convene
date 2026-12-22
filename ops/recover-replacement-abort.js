// Recovery for the synthetic same-host Testnet journey if interrupted.
// Never run while ops/testnet-replacement-abort.js is also active.
import {readFile,writeFile} from 'node:fs/promises';import {homedir} from 'node:os';import {join} from 'node:path';import * as age from 'age-encryption';import {JsonRpcProvider,Wallet,Contract} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};import {reclaim,redeem} from '../packages/sdk/src/protocol.js';import {funding,rights,h,tree} from '../packages/sdk/src/notes.js';import {proveLocal} from '../packages/sdk/src/local-prover.js';
const p=new JsonRpcProvider(process.env.CONVENE_TESTNET_RPC??'http://127.0.0.1:18549',97,{staticNetwork:true,cacheTimeout:-1});if(await p.send('eth_chainId',[])!=='0x61')throw Error('Wrong network');
const dir=join(homedir(),'.local/state/convene-97'),dec=new age.Decrypter();dec.addIdentity(await readFile(join(dir,'local.identity'),'utf8'));
const vault=JSON.parse(await dec.decrypt(await readFile(join(dir,'roles.age')),'text'));if(vault.chainId!==97)throw Error('Wrong vault');
const role=name=>new Wallet(vault.wallets.find(w=>w.role===name).privateKey,p),sender=role('deployer');
const notes=[];for(let i=0;i<4;i++){const n=JSON.parse(await dec.decrypt(await readFile(join(dir,'replacement-abort-note-'+i+'.age')),'text'));for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])n[key]=BigInt(n[key]);notes.push(n);}
const path='evidence/deployments/testnet-replacement-abort.json',evidence=JSON.parse(await readFile(path));if(evidence.chainId!==97||notes.some(n=>String(n.policy)!==evidence.policy))throw Error('Wrong evidence');
const round=new Contract(evidence.launcher,abi,sender),config=await round.config(),policy=await round.policy();if(String(policy)!==evidence.policy)throw Error('Wrong round');
async function confirmed(name,tx){const row={name,hash:tx.hash,state:'submitted'};evidence.transactions.push(row);await writeFile(path,JSON.stringify(evidence,null,2)+'\n');const r=await tx.wait(2,120000);if(!r||r.status!==1)throw Error('Transaction failed');Object.assign(row,{state:'confirmed',block:r.blockNumber,blockHash:r.blockHash,gasUsed:String(r.gasUsed)});await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log(name,tx.hash);return r;}
if(await round.phase()<4n){const deadline=await round.deadline();console.log('Waiting for the permissionless deadline',String(deadline));while(BigInt((await p.getBlock('latest')).timestamp)<deadline)await new Promise(resolve=>setTimeout(resolve,4000));await confirmed('cancel interrupted round',await round.cancelExpired());}
if(await round.phase()!==5n)throw Error('Round is not cancelled');
const n=Number(await round.deposited(0)),deposits=await Promise.all(Array.from({length:n},(_,i)=>round.deposits(0,i))),root=await round.fundingRoot(0);if(tree(deposits).root!==root)throw Error('Inventory mismatch');
const seatCount=Number(await round.size()),creditCount=Number(await round.rotations()),seats=[];for(let i=0;i<seatCount;i++){const x=await round.seats(i);seats.push({role:Number(x.role),bucket:Number(x.bucket),revision:Number(x.revision),condition:x.condition,owner:x.owner,output:x.output});}
const credits=[];for(let i=0;i<creditCount;i++){const x=await round.credits(i);credits.push({bucket:Number(x.bucket),output:x.output});}
const s={policy,phase:5,mask:Number(await round.mask()),outcome:await round.outcome(),seats,credits,roots:[root],deposits:[deposits],unit:config.unit,legacyUnit:0n,allocation:config.allocation,conversion:0n,legacy:config.legacy,token:'0x0000000000000000000000000000000000000000'};
for(let i=0;i<notes.length;i++){
 const n=notes[i],marker=funding(n).marker,used=await round.usedFunding(marker),latest=await p.getBlock('latest'),expiry=BigInt(latest.timestamp+3600),recipient=role('recipient-'+i).address;
 if(!deposits.includes(funding(n).leaf))continue;
 if(!used){await confirmed('recover unenrolled note',await round.reclaim(await proveLocal('reclaim',reclaim(s,n,recipient,expiry))));continue;}
 const right=rights(n),current=seats.some(x=>x.output===right.output),replaced=credits.some(x=>x.output===right.refund);
 if(!current&&!replaced)continue;
 const terminal=replaced?n.refund_key:n.terminal;if(await round.spent(h(14,policy,terminal)))continue;
 await confirmed('recover terminal entitlement',await round.redeem(await proveLocal('redeem',redeem(s,n,recipient,expiry,replaced))));
}
if(await round.principal(0)!==0n||await p.getBalance(evidence.launcher)!==0n)throw Error('Outstanding escrow remains');
evidence.recoveryCompleted=true;await writeFile(path,JSON.stringify(evidence,null,2)+'\n');console.log('Interrupted synthetic escrow fully recovered');p.destroy();
