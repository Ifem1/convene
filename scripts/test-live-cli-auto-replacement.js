// Read-only test of local recovery using two previously redeemed synthetic
// notes from the same-host replacement/cancellation journey. No broadcasts.
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {spawn} from 'node:child_process';
import {Decrypter} from 'age-encryption';
import {Interface,JsonRpcProvider,keccak256} from 'ethers';
import {backupNote} from '../packages/sdk/src/notes.js';
import abi from '../contracts/Convene.abi.json' with {type:'json'};

const root=join(homedir(),'.local/state/convene-97'),dir=mkdtempSync(join(root,'auto-replacement-check-'));
const provider=new JsonRpcProvider('http://127.0.0.1:18549',97,{staticNetwork:true});
try{
 const old=JSON.parse(readFileSync('evidence/deployments/testnet-cancellation-manifest.json'));
 const round=JSON.parse(readFileSync('evidence/deployments/testnet-replacement-abort.json'));
 if(await provider.send('eth_chainId',[])!=='0x61'||round.chainId!==97)throw Error('Wrong chain');
 const code=await provider.getCode(round.launcher),cloneHash=old.runtime[old.launcher];
 if(code==='0x'||keccak256(code)!==cloneHash)throw Error('Unexpected launcher code');
 const pins={...old,launcher:round.launcher,policy:round.policy,runtime:{...old.runtime,[round.launcher]:cloneHash}};
 const manifest=join(dir,'manifest.json');writeFileSync(manifest,JSON.stringify(pins),{mode:0o600,flag:'wx'});
 const decryptor=new Decrypter();decryptor.addIdentity(readFileSync(join(root,'local.identity'),'utf8'));
 const results=[],iface=new Interface(abi),conflict=iface.getError('Conflict').selector;
 for(const [index,expected] of [[0,'departed'],[3,'refund']]){
  const note=JSON.parse(await decryptor.decrypt(readFileSync(join(root,`replacement-abort-note-${index}.age`)),'text'));
  for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])note[key]=BigInt(note[key]);
  const password='synthetic local command-line passphrase',input=join(dir,`note-${index}.json`),output=join(dir,`tx-${index}.json`);
  writeFileSync(input,JSON.stringify(await backupNote(note,password)),{mode:0o600,flag:'wx'});
  const child=spawn(process.execPath,['ops/recover.js',manifest,input,'auto','0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE',output],{env:{...process.env,BSC_TESTNET_RPC:'http://127.0.0.1:18549'},stdio:['ignore','ignore','ignore','pipe']});
  child.stdio[3].end(password+'\n');
  const status=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
  if(status!==0)throw Error('Local CLI failed');
  const result=JSON.parse(readFileSync(output)),parsed=iface.parseTransaction({data:result.tx.data});
  if(result.tx.chainId!==97||result.method!==expected||result.spendStatus!=='unknown'||parsed.name!=='redeem'||result.amount!=='1000000000000000')throw Error('Unexpected recovery request');
  let rejected=false;
  try{await provider.call({to:result.tx.to,data:result.tx.data,value:0n});}catch(error){if(error.code!=='CALL_EXCEPTION'||error.data?.slice(0,10)!==conflict)throw error;rejected=true;}
  if(!rejected)throw Error('Already consumed entitlement unexpectedly accepted');
  results.push({candidate:expected,generatedLocally:true,unsigned:true,spentConflict:true});
 }
 writeFileSync('evidence/deployments/recovery-cli-auto-replacement-live.json',JSON.stringify({chainId:97,launcher:round.launcher,sameHost:true,results,broadcast:false},null,2)+'\n');
 console.log('PASS: local recovery selected departed and refund proofs; chain rejected both previously spent entitlements');
}finally{provider.destroy();rmSync(dir,{recursive:true,force:true});}
