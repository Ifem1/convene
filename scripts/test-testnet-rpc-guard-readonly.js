// Starts a temporary local guard with synthetic policy and an empty journal.
// This is a read-only network check; no signed transaction is created or sent.
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {JsonRpcProvider} from 'ethers';

const root=resolve('.scratch');await mkdir(root,{recursive:true,mode:0o700});const dir=await mkdtemp(join(root,'rpc-guard-'));
const zeroAddress=n=>'0x'+n.toString(16).padStart(40,'0');let child;
try{
 const policy={chainId:97,senders:[zeroAddress(1)],gasLimitCap:'100000',gasPriceCapWei:'1000000000',minimumBalanceWei:'1000',rules:[{to:zeroAddress(2),selectors:[],allowEmptyData:true,maxValueWei:'1'}]};
 await writeFile(join(dir,'write-policy.json'),JSON.stringify(policy),{mode:0o600,flag:'wx'});
 await writeFile(join(dir,'journey-journal.json'),JSON.stringify({chainId:97,transactions:[]}),{mode:0o600,flag:'wx'});
 child=spawn(process.execPath,['ops/testnet-rpc-guard.js',dir,'journey-journal.json'],{stdio:['ignore','pipe','pipe']});
 let ready=false;
 await new Promise((resolvePromise,reject)=>{
  const timer=setTimeout(()=>reject(Error('Guard startup timeout')),45000);
  child.stdout.on('data',chunk=>{if(String(chunk).includes('listening on loopback')){ready=true;clearTimeout(timer);resolvePromise();}});
  child.once('exit',()=>{if(!ready){clearTimeout(timer);reject(Error('Guard startup failed'));}});
  child.once('error',()=>{clearTimeout(timer);reject(Error('Guard startup failed'));});
 });
 const p=new JsonRpcProvider('http://127.0.0.1:18555',97,{staticNetwork:true,cacheTimeout:-1});
 try{
  const chain=await p.send('eth_chainId',[]),genesis=await p.getBlock(0);
  if(chain!=='0x61'||genesis?.hash!=='0x6d3c66c5357ec91d5c43af47e234a939b22557cbb552dc45bebbceeed90fbe34')throw Error('Wrong Testnet');
  await writeFile('evidence/deployments/testnet-rpc-guard-readonly.json',JSON.stringify({chainId:97,genesis:genesis.hash,upstreams:['BNB Testnet data-seed','PublicNode'],bothGenesisVerifiedAtStartup:true,loopbackOnly:true,syntheticEmptyJournal:true,signedTransactionCreated:false,broadcast:false},null,2)+'\n');
  console.log('PASS: scoped loopback transport read the BSC Testnet chain and genesis; no transaction was created');
 }finally{p.destroy();}
}finally{
 if(child){child.kill('SIGTERM');await new Promise(resolvePromise=>{if(child.exitCode!==null||child.signalCode!==null)return resolvePromise();child.once('exit',resolvePromise);});}
 await rm(dir,{recursive:true,force:true});
}
