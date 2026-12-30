// Read only already-public synthetic payments; never query a note-specific key.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {Interface} from 'ethers';
import {readMatchedPaymentHistory} from '../packages/sdk/src/payment-history.js';

const urls=['https://bsc-testnet-rpc.publicnode.com','https://bsc-prebsc-dataseed.bnbchain.org'];
const rpc=url=>{
 const send=async(method,params)=>{const response=JSON.parse(execFileSync('curl',['-fsS','--max-time','25','-H','Content-Type: application/json','--data-binary','@-',url],{input:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}));if(response.error)throw Error('RPC error');return response.result;};
 return {send,getBlock:async n=>send('eth_getBlockByNumber',['0x'+n.toString(16),false]),getLogs:async filter=>{
  const logs=await send('eth_getLogs',[{address:filter.address,fromBlock:'0x'+filter.fromBlock.toString(16),toBlock:'0x'+filter.toBlock.toString(16),topics:filter.topics}]);
  return logs.map(log=>({...log,blockNumber:Number(BigInt(log.blockNumber)),index:Number(BigInt(log.logIndex))}));
 }};
};
const round=JSON.parse(readFileSync('evidence/deployments/testnet-replacement-abort.json'));
const creation=round.transactions.find(x=>x.name==='portal registers launcher'),refunds=round.transactions.filter(x=>x.name==='private refund proof');
if(round.chainId!==97||refunds.length!==4||!creation)throw Error('Unexpected recorded synthetic round');
const last=refunds.at(-1),args={launcher:round.launcher,startBlock:creation.block,height:last.block,hash:last.blockHash};
const providers=urls.map(rpc),markers=await readMatchedPaymentHistory(providers[0],providers[1],args,200);
if(markers.size!==4)throw Error('Payment event mismatch');
const iface=new Interface(['event Paid(uint256 marker,address asset,address recipient,uint256 amount)']);
for(const tx of refunds){
 const receipt=await providers[0].send('eth_getTransactionReceipt',[tx.hash]);
 const logs=receipt.logs.filter(x=>x.address.toLowerCase()===round.launcher.toLowerCase()&&x.topics[0].toLowerCase()===iface.getEvent('Paid').topicHash.toLowerCase());
 if(logs.length!==1||!markers.has(iface.parseLog(logs[0]).args.marker))throw Error('Refund event missing');
}
writeFileSync('evidence/deployments/payment-history-two-rpc.json',JSON.stringify({chainId:97,launcher:round.launcher,startBlock:args.startBlock,endBlock:args.height,endBlockHash:args.hash,providers:urls,providerAdministrativeIndependence:'not established',publicPaymentCount:markers.size,fullPublicEventsMatched:true,allRecordedRefundReceiptsMatched:true,markerFilteredQueries:false,broadcast:false},null,2)+'\n');
console.log('PASS: two RPCs returned all four recorded synthetic payments using whole-round event queries');
