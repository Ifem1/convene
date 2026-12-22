// Read-only integration check. Indexes public factory logs over a short range.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PersistentChain} from '../services/indexer/src/persistent-chain.js';
import {pollChain} from '../services/indexer/src/ingest.js';
const url=process.env.BSC_TESTNET_RPC??'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const rpc={send:async(method,params)=>{
 const out=execFileSync('curl',['-fsS','--max-time','25','-H','Content-Type: application/json','--data-binary','@-',url],{input:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
 const parsed=JSON.parse(out);if(parsed.error)throw Error('RPC error');return parsed.result;
}};
if(await rpc.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
const head=Number(BigInt(await rpc.send('eth_blockNumber',[]))),anchorNumber=head-4;
const anchor=await rpc.send('eth_getBlockByNumber',['0x'+anchorNumber.toString(16),false]);
const config={chainId:97,anchor:{number:anchorNumber,hash:anchor.hash},confirmations:2};
const dir=mkdtempSync(join(tmpdir(),'convene-public-index-'));
try{
 let db=new PersistentChain(join(dir,'index.sqlite'),config);
 const result=await pollChain(db,rpc,['0x64b191d795a252ccffdadbea29a2f48e131281ad']);
 const state=db.snapshot(),logs=db.logs();db.close();
 db=new PersistentChain(join(dir,'index.sqlite'),config);
 if(JSON.stringify(db.snapshot())!==JSON.stringify(state))throw Error('Restart mismatch');db.close();
 writeFileSync('evidence/deployments/indexer-readonly.json',JSON.stringify({chainId:97,anchor:config.anchor,result,blockHashes:state.blocks.map(b=>b.hash),publicLogCount:logs.length},null,2)+'\n');
 console.log('PASS: read-only chain-97 index, canonical headers and restart');
}finally{rmSync(dir,{recursive:true,force:true});}
