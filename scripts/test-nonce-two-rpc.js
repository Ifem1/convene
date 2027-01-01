// Read only. Uses a public deployer address and a nonexistent synthetic hash;
// creates no signed transaction and sends no broadcast.
import {readFile,writeFile} from 'node:fs/promises';import {JsonRpcProvider} from 'ethers';import {reconcileNonce} from '../ops/lib/nonce-reconciliation.js';
const urls=['http://127.0.0.1:18554','http://127.0.0.1:18556'],providers=urls.map(url=>new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1}));
try{
 const manifest=JSON.parse(await readFile('evidence/deployments/testnet-contracts.json')),hash='0x'+'00'.repeat(32),from=manifest.deployer;
 const genesis='0x6d3c66c5357ec91d5c43af47e234a939b22557cbb552dc45bebbceeed90fbe34';
 const rows=await Promise.all(providers.map(async p=>{
  const [chain,block,latest,pending,transaction]=await Promise.all([p.send('eth_chainId',[]),p.send('eth_getBlockByNumber',['0x0',false]),p.send('eth_getTransactionCount',[from,'latest']),p.send('eth_getTransactionCount',[from,'pending']),p.send('eth_getTransactionByHash',[hash])]);
  if(chain!=='0x61'||block?.hash!==genesis)throw Error('Wrong chain');return {latest,pending,transaction};
 }));
 const nonce=Number(BigInt(rows[0].latest));if(!Number.isSafeInteger(nonce))throw Error('Invalid nonce');const state=reconcileNonce({hash,from,nonce},rows);
 await writeFile('evidence/deployments/nonce-two-rpc-readonly.json',JSON.stringify({chainId:97,address:from,sources:['PublicNode','BNB Testnet data-seed'],observations:rows.map(({latest,pending})=>({latest,pending})),state,syntheticHashOnly:true,signedTransactionCreated:false,broadcast:false,limitations:'Pending pools are not complete and provider independence is not established.'},null,2)+'\n');
 console.log('PASS: two Testnet endpoints agreed on public nonce observations; no transaction was created');
}finally{providers.forEach(p=>p.destroy());}
