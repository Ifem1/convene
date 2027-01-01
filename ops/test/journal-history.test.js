import test from 'node:test';import assert from 'node:assert/strict';import {checkJournalHistory} from '../lib/journal-history.js';
const genesis='0x6d3c66c5357ec91d5c43af47e234a939b22557cbb552dc45bebbceeed90fbe34',blockHash='0x'+'aa'.repeat(32),anchorHash='0x'+'bb'.repeat(32),txHash='0x'+'11'.repeat(32),pendingHash='0x'+'22'.repeat(32);
function provider({wrongReceipt=false,changedAnchor=false}={}){let anchorReads=0;return {send:async(method,args)=>{
 if(method==='eth_chainId')return '0x61';if(method==='eth_blockNumber')return '0x14';
 if(method==='eth_getBlockByNumber'){if(args[0]==='0x0')return {hash:genesis};if(args[0]==='0x9')return {hash:changedAnchor&&++anchorReads>1?'0x'+'cc'.repeat(32):anchorHash};if(args[0]==='0x5')return {hash:blockHash};}
 if(method==='eth_getTransactionReceipt')return {transactionHash:txHash,blockHash:wrongReceipt?'0x'+'dd'.repeat(32):blockHash,blockNumber:'0x5',status:'0x1'};throw Error('Unexpected method');}};}
const journals=()=>[{chainId:97,transactions:[{hash:txHash,state:'confirmed',block:5,blockHash}]},{chainId:97,transactions:[]}];
test('two sources verify all supplied confirmed history against a rechecked common anchor',async()=>{
 const result=await checkJournalHistory({providers:[provider(),provider()],journals:journals(),confirmations:12});assert.equal(result.confirmed,1);assert.equal(result.anchorBlock,9);
});
test('history rejects orphaned receipts, changed anchors and unresolved transactions in either journal',async()=>{
 await assert.rejects(checkJournalHistory({providers:[provider(),provider({wrongReceipt:true})],journals:journals()}),/receipt changed/);
 await assert.rejects(checkJournalHistory({providers:[provider(),provider({changedAnchor:true})],journals:journals()}),/anchor changed/);
 const j=journals();j[1].transactions.push({hash:pendingHash,state:'prepared'});
 await assert.rejects(checkJournalHistory({providers:[provider(),provider()],journals:j}),/Unresolved transaction/);
 assert.equal((await checkJournalHistory({providers:[provider(),provider()],journals:j,candidateHash:pendingHash})).prepared,1);
 j[1].transactions[0].state='reverted';await assert.rejects(checkJournalHistory({providers:[provider(),provider()],journals:j}),/Reverted/);
});

test('history reader requires both restricted journal files',async()=>{
 const {mkdirSync,mkdtempSync,writeFileSync,chmodSync,rmSync}=await import('node:fs'),{join}=await import('node:path'),{createJournalHistoryChecker}=await import('../lib/journal-history.js');
 const root=join(process.cwd(),'.scratch');mkdirSync(root,{recursive:true,mode:0o700});const dir=mkdtempSync(join(root,'history-'));
 const first=join(dir,'journey-journal.json'),second=join(dir,'recovery-journal.json'),j=journals(),check=createJournalHistoryChecker({providers:[provider(),provider()],runDir:dir});
 try{
  writeFileSync(first,JSON.stringify(j[0]),{mode:0o600});await assert.rejects(check(),{code:'ENOENT'});
  writeFileSync(second,JSON.stringify(j[1]),{mode:0o600});assert.equal((await check()).confirmed,1);
  chmodSync(second,0o644);await assert.rejects(check(),/Unsafe history file/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
