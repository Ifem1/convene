// Read-only comparison of the already-public synthetic refund event.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PersistentChain} from '../services/indexer/src/persistent-chain.js';
import {pollChain} from '../services/indexer/src/ingest.js';
const urls=['https://bsc-testnet-rpc.publicnode.com','https://bsc-prebsc-dataseed.bnbchain.org'];
const rpc=url=>({send:async(method,params)=>{const body=JSON.stringify({jsonrpc:'2.0',id:1,method,params});const response=JSON.parse(execFileSync('curl',['-fsS','--max-time','25','-H','Content-Type: application/json','--data-binary','@-',url],{input:body}));if(response.error)throw Error('RPC error');return response.result;}});
const [primary,secondary]=urls.map(rpc),n=149947937;
if(await primary.send('eth_chainId',[])!=='0x61'||await secondary.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
const anchor=await primary.send('eth_getBlockByNumber',['0x'+n.toString(16),false]);if(!anchor)throw Error('Missing anchor');
const config={chainId:97,anchor:{number:n,hash:anchor.hash},confirmations:1},dir=mkdtempSync(join(tmpdir(),'convene-two-rpc-'));
try{
 let db=new PersistentChain(join(dir,'index.sqlite'),config);
 const result=await pollChain(db,primary,['0x5dce82093e7a7f2ad4e0fc2818d12fd68b5eb6d4'],{maxBlocks:1,secondProvider:secondary});
 const logs=db.logs();if(!logs.some(x=>x.transactionHash==='0x05bba9f146e4b81f92f47afb0a682de0b054f59fbc9233f0e0c5b04fd4812ae0'))throw Error('Expected public refund event missing');
 db.close();db=new PersistentChain(join(dir,'index.sqlite'),config);if(db.logs().length!==logs.length)throw Error('Restart mismatch');db.close();
 writeFileSync('evidence/deployments/indexer-two-rpc-readonly.json',JSON.stringify({chainId:97,providers:urls,providerAdministrativeIndependence:'not established',anchor:config.anchor,result,publicLogCount:logs.length,refundTransactionFound:true,matchingHeadersAndLogs:true,broadcast:false},null,2)+'\n');
 console.log('PASS: two RPC endpoints agreed on the public refund event and chain headers');
}finally{rmSync(dir,{recursive:true,force:true});}
