import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PersistentChain} from '../src/persistent-chain.js';
import {pollChain} from '../src/ingest.js';
const hash=n=>'0x'+n.toString(16).padStart(64,'0');
const address='0x'+'11'.repeat(20);
const block=(n,id,parent)=>({number:n,hash:hash(id),parentHash:hash(parent),logs:[]});
const config={chainId:97,anchor:{number:10,hash:hash(10)},confirmations:2};
test('persistent reconciliation survives restart, rolls back reorgs and rejects inconsistent batches atomically',()=>{
 const dir=mkdtempSync(join(tmpdir(),'convene-index-')),path=join(dir,'index.sqlite');
 try{
  let chain=new PersistentChain(path,config);
  chain.apply([block(11,11,10),block(12,12,11)]);chain.close();
  chain=new PersistentChain(path,config);
  assert.equal(chain.snapshot().blocks.length,2);
  const change=chain.apply([block(12,22,11),block(13,23,22)]);
  assert.deepEqual(change.removed.map(x=>x.hash),[hash(12)]);
  const before=JSON.stringify(chain.snapshot());
  assert.throws(()=>chain.apply([block(14,24,999)]));
  assert.equal(JSON.stringify(chain.snapshot()),before);
  chain.close();
  assert.throws(()=>new PersistentChain(path,{...config,confirmations:3}));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('poller rejects wrong chain, stale sources and mixed-block snapshots without committing',async()=>{
 const chain=new PersistentChain(':memory:',config);let chainId='0x61',reorg=false,calls=0,invalidLog=false;
 const event={blockNumber:'0xb',blockHash:hash(11),transactionHash:hash(50),transactionIndex:'0x0',logIndex:'0x0',address,topics:[hash(60)],data:'0x',sensitive:'must not persist'};
 const blocks={10:block(10,10,9),11:block(11,11,10),12:block(12,12,11)};
 const rpc={send:async(method,args)=>{
  if(method==='eth_chainId')return chainId;
  if(method==='eth_blockNumber')return '0xc';
  if(method==='eth_getLogs'){const start=Number(BigInt(args[0].fromBlock));return start<=11?[{...event,blockHash:invalidLog?hash(99):event.blockHash}]:[];}
  if(method==='eth_getBlockByNumber'){
   const n=Number(BigInt(args[0])),b=blocks[n];
   if(!b)return null;
   if(reorg&&n===12&&++calls===3){reorg=false;return {number:'0xc',hash:hash(99),parentHash:b.parentHash};}
   return {number:'0x'+n.toString(16),hash:b.hash,parentHash:b.parentHash};
  }
 }};
 try{
  invalidLog=true;await assert.rejects(pollChain(chain,rpc,[address]));
  assert.equal(chain.snapshot().blocks.length,0);invalidLog=false;
  assert.deepEqual(await pollChain(chain,rpc,[address]),{added:2,removed:0,tip:12});
  assert.equal(chain.logs().length,1);assert.equal(chain.logs()[0].confirmed,true);assert.equal('sensitive' in chain.logs()[0],false);
  chainId='0x38';await assert.rejects(pollChain(chain,rpc,[address]));chainId='0x61';
  blocks[12]=block(12,22,11);reorg=true;
  await assert.rejects(pollChain(chain,rpc,[address]));
  assert.equal(chain.snapshot().blocks.at(-1).hash,hash(12));
  assert.deepEqual(await pollChain(chain,rpc,[address]),{added:1,removed:1,tip:12});
 }finally{chain.close();}
});
