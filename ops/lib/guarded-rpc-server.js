// Local JSON-RPC boundary. It does not authorize transactions on its own:
// the policy, journal, proof statements and signer still need independent
// validation. Do not log request bodies, proofs, identifiers or network data.
import {createServer} from 'node:http';
import {assessTestnetRawTransaction} from './testnet-write-guard.js';

const READS=new Set(['eth_chainId','net_version','web3_clientVersion','eth_blockNumber','eth_getBlockByNumber','eth_getBlockByHash','eth_getBalance',
 'eth_getTransactionCount','eth_getCode','eth_getStorageAt','eth_getProof','eth_getAccountInfo','eth_getTransactionReceipt','eth_getTransactionByHash',
 'eth_getLogs','eth_call','eth_estimateGas','eth_gasPrice','eth_feeHistory']);
const validId=id=>id===null||typeof id==='string'||(Number.isSafeInteger(id)&&id>=0);
function validRequest(row){return row&&typeof row==='object'&&!Array.isArray(row)&&row.jsonrpc==='2.0'&&validId(row.id)&&typeof row.method==='string'&&Array.isArray(row.params);}
const failure=id=>({jsonrpc:'2.0',id:validId(id)?id:null,error:{code:-32000,message:'Request rejected by local guard'}});

export function createGuardedRpcServer({forward,verifyChain,loadState,checkBalance,checkNonce}){
 if(typeof forward!=='function'||typeof verifyChain!=='function'||typeof loadState!=='function'||typeof checkBalance!=='function'||typeof checkNonce!=='function')throw Error('Invalid transport configuration');
 return createServer((req,res)=>{
  if(req.method!=='POST'||req.url!=='/'){res.writeHead(404);res.end();return;}
  // A browser can send a cross-origin "simple" POST without a CORS preflight.
  // This local-only RPC is for native clients, not web pages: reject browser
  // origins and non-loopback Host headers as well as non-JSON content types.
  // These checks do not authenticate other processes on the same machine.
  const host=req.headers.host;
  if(typeof host!=='string'||!/^127\.0\.0\.1(?::[0-9]{1,5})?$/.test(host)||
     req.headers.origin!==undefined||req.headers['sec-fetch-site']!==undefined||
     typeof req.headers['content-type']!=='string'||!/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?\s*$/i.test(req.headers['content-type'])){
   res.writeHead(403,{'Cache-Control':'no-store'});res.end();return;
  }
  let size=0,parts=[],tooLarge=false;
  req.on('data',chunk=>{size+=chunk.length;if(size>2_000_000){tooLarge=true;parts=[];}else if(!tooLarge)parts.push(chunk);});
  req.on('end',async()=>{
   if(tooLarge){res.writeHead(413);res.end();return;}
   let body,id=null;
   try{
    body=JSON.parse(Buffer.concat(parts).toString('utf8'));parts=[];
    if(Array.isArray(body)){
     if(!body.length||body.length>100||body.some(row=>!validRequest(row)||!READS.has(row.method)))throw Error('Invalid batch');
    }else{
     if(!validRequest(body))throw Error('Invalid request');id=body.id;
     if(body.method==='eth_sendRawTransaction'){
      if(body.params.length!==1||typeof body.params[0]!=='string'||!await verifyChain())throw Error('Invalid write');
      const {journal,policy}=await loadState(),assessment=assessTestnetRawTransaction(body.params[0],journal,policy),balance=await checkBalance(assessment.from);
      if(typeof balance!=='bigint'||balance<assessment.maximumCost+assessment.minimumBalance)throw Error('Insufficient balance margin');
      if(!await checkNonce(assessment))throw Error('Unreconciled nonce');
     }else if(!READS.has(body.method))throw Error('Invalid method');
    }
    const response=await forward(body);
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(response));
   }catch{
    if(!res.headersSent)res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(failure(id)));
   }
  });
  req.on('error',()=>{if(!res.headersSent)res.writeHead(400);res.end();});
 });
}
