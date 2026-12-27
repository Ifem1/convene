// Historical synthetic note only: no broadcasting or secret output.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {spawn} from 'node:child_process';
import {Decrypter} from 'age-encryption';
import {Interface,JsonRpcProvider} from 'ethers';
import {backupNote} from '../packages/sdk/src/notes.js';
import abi from '../contracts/Convene.abi.json' with {type:'json'};

const root=join(homedir(),'.local/state/convene-97'),dir=mkdtempSync(join(root,'cli-recovery-check-'));
const provider=new JsonRpcProvider('http://127.0.0.1:18549',97,{staticNetwork:true});
const method=process.env.CONVENE_RECOVERY_METHOD??'unused';
if(!['auto','unused'].includes(method))throw Error('Unsupported test method');
try{
 const decryptor=new Decrypter();decryptor.addIdentity(readFileSync(join(root,'local.identity'),'utf8'));
 const note=JSON.parse(await decryptor.decrypt(readFileSync(join(root,'cancellation-note.age')),'text'));
 for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])note[key]=BigInt(note[key]);
 const password='synthetic local command-line passphrase';
 const backup=await backupNote(note,password),input=join(dir,'note.json'),output=join(dir,'unsigned.json');
 writeFileSync(input,JSON.stringify(backup),{mode:0o600,flag:'wx'});
 const args=['ops/recover.js','evidence/deployments/testnet-cancellation-manifest.json',input,method,'0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE',output];
 const child=spawn(process.execPath,args,{env:{...process.env,BSC_TESTNET_RPC:'http://127.0.0.1:18549'},stdio:['ignore','ignore','ignore','pipe']});
 child.stdio[3].end(password+'\n');
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
 if(code!==0)throw Error('Local CLI failed');
 const result=JSON.parse(readFileSync(output,'utf8')),iface=new Interface(abi),parsed=iface.parseTransaction({data:result.tx.data});
 if(result.tx.chainId!==97||parsed.name!=='reclaim'||result.method!=='unused'||result.spendStatus!=='unknown'||result.amount!=='1000000000000000'||result.recipient!=='0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE')throw Error('Unexpected recovery request');
 let rejected=false;
 try{await provider.call({to:result.tx.to,data:result.tx.data,value:0n});}catch(error){if(error.code!=='CALL_EXCEPTION')throw error;rejected=true;}
 if(!rejected)throw Error('Already consumed funding note unexpectedly accepted');
 const evidencePath=method==='auto'?'evidence/deployments/recovery-cli-auto-live.json':'evidence/deployments/recovery-cli-live.json';
 writeFileSync(evidencePath,JSON.stringify({chainId:97,launcher:result.tx.to,requestedMethod:method,method:'reclaim',amountWei:result.amount,locallyGeneratedProof:true,unsignedTransaction:true,spentReclaimRejected:true,broadcast:false},null,2)+'\n');
 console.log('PASS: standalone CLI prepared a proof; live chain rejected the already-spent note');
}finally{provider.destroy();rmSync(dir,{recursive:true,force:true});}
