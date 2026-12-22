import {getAddress} from 'ethers';
import {relayEnvelope,roundInterface} from './relay.js';

const methods=new Set(['enroll','substitute','submitDecision','redeem','reclaim']);
const hash=/^0x[0-9a-f]{64}$/;
const states=new Set(['unknown','pending','orphaned','confirmed','reverted']);

// The user chooses the HTTPS origin. A relay sees proof calldata, IP/timing,
// transaction hash and this short-lived operation capability; it never needs
// note openings, credential witnesses, the wallet address or a spend secret.
export function relayOrigin(value){
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||url.origin==='null')throw Error('Expected an HTTPS relay origin');
 return url.origin;
}

export async function prepareRelayRequest(transaction,expires,now=Math.floor(Date.now()/1000)){
 if(!transaction||transaction.chainId!==97||BigInt(transaction.value)!==0n||!Number.isSafeInteger(expires)||expires<=now||expires>now+300)throw Error('Invalid relay transaction');
 const launcher=getAddress(transaction.to),parsed=roundInterface.parseTransaction({data:transaction.data});
 if(!parsed||!methods.has(parsed.name)||roundInterface.encodeFunctionData(parsed.name,parsed.args)!==transaction.data)throw Error('Unsupported relay transaction');
 return relayEnvelope(launcher,parsed.name,parsed.args,expires);
}

async function jsonResponse(response){
 if(!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw Error('Invalid relay response');
 if(!response.body)throw Error('Empty relay response');
 const reader=response.body.getReader(),chunks=[];let length=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>4096)throw Error('Relay response too large');chunks.push(value);}
 }finally{await reader.cancel().catch(()=>{});}
 const joined=new Uint8Array(length);let offset=0;for(const chunk of chunks){joined.set(chunk,offset);offset+=chunk.length;}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(joined));
}
function options(method){return {method,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)};}

// A transport error is ambiguous: the relay might already have broadcast.
// Keep the exact envelope in memory and check the chain before another action.
export async function submitRelay(origin,request,fetchImpl=fetch){
 const base=relayOrigin(origin);
 const response=await fetchImpl(base+'/v1/relay',{...options('POST'),headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
 const result=await jsonResponse(response);
 if(response.status!==202||result.status!==202||result.id!==request.id||!hash.test(result.tx)||!states.has(result.state))throw Error('Relay did not accept the request');
 return {id:result.id,tx:result.tx,state:result.state};
}

export async function relayStatus(origin,operation,fetchImpl=fetch){
 if(!operation||!hash.test(operation.id)||!hash.test(operation.tx))throw Error('Invalid relay operation');
 const response=await fetchImpl(relayOrigin(origin)+'/v1/status',{...options('POST'),headers:{'Content-Type':'application/json'},body:JSON.stringify({id:operation.id})});
 const result=await jsonResponse(response);
 if(response.status!==200||result.status!==200||result.tx!==operation.tx||!states.has(result.state))throw Error('Invalid relay status');
 return result.state;
}

// A relay's status is advisory. Only the selected chain-97 RPC's receipt,
// canonical block and depth are used to report a confirmed or reverted result.
// This does not establish consensus finality or authenticate a dishonest RPC.
export async function observeRelayTransaction(provider,tx,expected,confirmations=12){
 if(!hash.test(tx)||!expected||expected.chainId!==97||BigInt(expected.value)!==0n||!Number.isSafeInteger(confirmations)||confirmations<1)throw Error('Invalid transaction');
 if(await provider.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
 const receipt=await provider.send('eth_getTransactionReceipt',[tx]);
 if(!receipt)return {state:'pending'};
 if(receipt.transactionHash?.toLowerCase()!==tx||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(receipt.blockNumber)||!hash.test(receipt.blockHash)||!['0x0','0x1'].includes(receipt.status))throw Error('Invalid receipt');
 const [block,head,last,chain,transaction]=await Promise.all([provider.send('eth_getBlockByNumber',[receipt.blockNumber,false]),provider.send('eth_blockNumber',[]),provider.send('eth_getTransactionReceipt',[tx]),provider.send('eth_chainId',[]),provider.send('eth_getTransactionByHash',[tx])]);
 if(chain!=='0x61'||!block||block.number!==receipt.blockNumber||!last||last.blockHash!==receipt.blockHash||last.blockNumber!==receipt.blockNumber||last.status!==receipt.status||last.transactionHash?.toLowerCase()!==tx)throw Error('Receipt changed');
 // A malicious relay can return the hash of an unrelated confirmed transaction.
 // Verify the actual chain transaction is exactly the requested public call.
 if(!transaction||transaction.hash?.toLowerCase()!==tx||getAddress(transaction.to)!==getAddress(expected.to)||transaction.input!==expected.data||BigInt(transaction.value)!==0n||transaction.blockHash!==receipt.blockHash||transaction.blockNumber!==receipt.blockNumber||(transaction.chainId!==undefined&&BigInt(transaction.chainId)!==97n))throw Error('Transaction does not match request');
 if(block.hash!==receipt.blockHash)return {state:'orphaned'};
 if(!/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(head))throw Error('Invalid chain height');
 const depth=BigInt(head)-BigInt(receipt.blockNumber)+1n;
 if(depth<1n||depth>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Invalid receipt height');
 return {state:depth<BigInt(confirmations)?'pending':receipt.status==='0x1'?'confirmed':'reverted',depth:Number(depth)};
}
