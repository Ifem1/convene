// Experimental local transport for journaled synthetic Testnet transactions.
// It never receives private keys or witnesses. The journey authorizer, pinned
// contracts, proof verification, spend budget and owner recovery remain
// separate mandatory controls. Do not expose this loopback server publicly.
import {lstat,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {createGuardedRpcServer} from './lib/guarded-rpc-server.js';
import {reconcileNonce} from './lib/nonce-reconciliation.js';

const UPSTREAM='https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const SECONDARY='https://bsc-testnet-rpc.publicnode.com';
const GENESIS='0x6d3c66c5357ec91d5c43af47e234a939b22557cbb552dc45bebbceeed90fbe34';
const curlEnv=Object.fromEntries(['PATH','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','NO_PROXY','http_proxy','https_proxy','all_proxy','no_proxy','SSL_CERT_FILE','CURL_CA_BUNDLE'].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]));
async function privateJson(path){
 const s=await lstat(path);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('Unsafe private file');
 return JSON.parse((await readFile(path)).toString('utf8'));
}
function forwardAt(upstream,body){return new Promise((resolvePromise,reject)=>{
 const child=spawn('curl',['-q','-fsS','--max-time','30','-H','Content-Type: application/json','--data-binary','@-',upstream],{env:curlEnv,stdio:['pipe','pipe','ignore']});
 let size=0,chunks=[],failed=false;
 child.stdout.on('data',chunk=>{size+=chunk.length;if(size>8_000_000){failed=true;chunks=[];child.kill();}else if(!failed)chunks.push(chunk);});
 child.once('error',()=>{failed=true;reject(Error('Upstream unavailable'));});
 child.once('close',code=>{if(failed||code!==0){reject(Error('Upstream unavailable'));return;}try{resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('Invalid upstream response'));}});
 child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(body));
});}
const forward=body=>forwardAt(UPSTREAM,body);
async function verifyChain(){
 try{
  const identities=await Promise.all([UPSTREAM,SECONDARY].map(async url=>{
   const [chain,genesis]=await Promise.all([forwardAt(url,{jsonrpc:'2.0',id:1,method:'eth_chainId',params:[]}),forwardAt(url,{jsonrpc:'2.0',id:2,method:'eth_getBlockByNumber',params:['0x0',false]})]);
   return chain.result==='0x61'&&genesis.result?.hash===GENESIS;
  }));return identities.every(Boolean);
 }catch{return false;}
}
async function main(){
 if(process.argv.length!==4||!['journey-journal.json','recovery-journal.json'].includes(process.argv[3]))throw Error('Expected private run directory and journal name');
 const dir=resolve(process.argv[2]),s=await lstat(dir);
 if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('Unsafe private directory');
 const policyPath=join(dir,'write-policy.json'),journalPath=join(dir,process.argv[3]);
 const loadState=async()=>({policy:await privateJson(policyPath),journal:await privateJson(journalPath)});
 const checkBalance=async address=>{
  const rows=await Promise.all([UPSTREAM,SECONDARY].map(url=>forwardAt(url,{jsonrpc:'2.0',id:3,method:'eth_getBalance',params:[address,'latest']})));
  if(rows.some(response=>typeof response.result!=='string'||!/^0x[0-9a-fA-F]+$/.test(response.result))||BigInt(rows[0].result)!==BigInt(rows[1].result))throw Error('Balance sources disagree');
  return BigInt(rows[0].result);
 };
 const checkNonce=async assessment=>{
  const observations=await Promise.all([UPSTREAM,SECONDARY].map(async url=>{
   const rows=await Promise.all([
    forwardAt(url,{jsonrpc:'2.0',id:4,method:'eth_getTransactionCount',params:[assessment.from,'latest']}),
    forwardAt(url,{jsonrpc:'2.0',id:5,method:'eth_getTransactionCount',params:[assessment.from,'pending']}),
    forwardAt(url,{jsonrpc:'2.0',id:6,method:'eth_getTransactionByHash',params:[assessment.hash]})]);
   if(rows.some(row=>row.error||!Object.hasOwn(row,'result')))throw Error('Nonce unavailable');
   return {latest:rows[0].result,pending:rows[1].result,transaction:rows[2].result};
  }));reconcileNonce(assessment,observations);return true;
 };
 const {policy,journal}=await loadState();if(policy.chainId!==97||journal.chainId!==97||!await verifyChain())throw Error('Wrong Testnet configuration');
 const server=createGuardedRpcServer({forward,verifyChain,loadState,checkBalance,checkNonce});
 server.listen(18555,'127.0.0.1',()=>console.log('Scoped Testnet transport listening on loopback.'));
 server.on('error',()=>{console.error('Scoped Testnet transport stopped.');process.exitCode=1;});
}
main().catch(()=>{console.error('Scoped Testnet transport could not start. Check the private configuration and Testnet endpoint.');process.exitCode=1;});
