// Read-only comparison of already-public synthetic Testnet receipts. No signed
// transaction is constructed and no note or private journal is loaded.
import {readFile,writeFile} from 'node:fs/promises';import {JsonRpcProvider} from 'ethers';import {checkJournalHistory} from '../ops/lib/journal-history.js';
const providers=['http://127.0.0.1:18554','http://127.0.0.1:18556'].map(url=>new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1}));
try{
 const evidence=JSON.parse(await readFile('evidence/deployments/testnet-replacement-abort.json','utf8'));
 if(evidence.chainId!==97||!Array.isArray(evidence.transactions)||evidence.transactions.length!==22)throw Error('Unexpected public fixture');
 const rows=evidence.transactions.map(({hash,state,block,blockHash})=>({hash,state,block,blockHash}));
 const result=await checkJournalHistory({providers,journals:[{chainId:97,transactions:rows.slice(0,18)},{chainId:97,transactions:rows.slice(18)}],confirmations:12});
 if(result.confirmed!==22||result.prepared!==0)throw Error('Incomplete public history');
 await writeFile('evidence/deployments/journal-history-two-rpc.json',JSON.stringify({chainId:97,source:'previously public same-host synthetic cancellation journey',sources:['PublicNode','BNB Testnet data-seed'],...result,broadcast:false,signedTransactionCreated:false,limitations:'The endpoints are not verified independently operated; common omission, dishonest state and deep reorganizations remain possible.'},null,2)+'\n');
 console.log('PASS: 22 public synthetic Testnet receipts matched both sources and their canonical blocks');
}finally{providers.forEach(p=>p.destroy());}
