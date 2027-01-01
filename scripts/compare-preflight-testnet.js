// Read-only, common-block comparison. Never sends a signed transaction.
import {spawn} from 'node:child_process';
import {JsonRpcProvider} from 'ethers';
import {comparePreflights} from '../packages/policy/src/preflight-compare.js';
const urls=[process.env.CONVENE_PREFLIGHT_RPC_A,process.env.CONVENE_PREFLIGHT_RPC_B];
if(urls.some(x=>!x)||urls[0]===urls[1])throw Error('Two distinct RPC endpoints are required');
const providers=urls.map(url=>new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1}));
const genesis='0x6d3c66c5357ec91d5c43af47e234a939b22557cbb552dc45bebbceeed90fbe34';
function run(url,height){return new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,['scripts/preflight-synthetic-success.js'],{env:{...process.env,CONVENE_TESTNET_RPC:url,CONVENE_PREFLIGHT_BLOCK:String(height)},stdio:['ignore','pipe','ignore']});let output='',size=0;
 child.stdout.on('data',chunk=>{size+=chunk.length;if(size>100000){child.kill();return;}output+=chunk;});
 child.once('error',()=>reject(Error('Preflight process failed')));child.once('exit',status=>{if(status!==0||size>100000){reject(Error('Preflight process failed'));return;}try{resolve(JSON.parse(output));}catch{reject(Error('Invalid preflight output'));}});
});}
try{
 const identities=await Promise.all(providers.map(async p=>({chain:await p.send('eth_chainId',[]),genesis:(await p.send('eth_getBlockByNumber',['0x0',false]))?.hash,head:BigInt(await p.send('eth_blockNumber',[]))})));
 if(identities.some(x=>x.chain!=='0x61'||x.genesis!==genesis||x.head<12n))throw Error('Wrong chain or insufficient confirmations');
 const height=Number((identities[0].head<identities[1].head?identities[0].head:identities[1].head)-12n);if(!Number.isSafeInteger(height))throw Error('Invalid height');
 const tag='0x'+height.toString(16),anchors=await Promise.all(providers.map(p=>p.send('eth_getBlockByNumber',[tag,false])));
 if(!anchors[0]?.hash||anchors[0].hash!==anchors[1]?.hash)throw Error('Sources disagree on block');
 const [first,second]=await Promise.all(urls.map(url=>run(url,height))),result=comparePreflights(first,second);
 const after=await Promise.all(providers.map(p=>p.send('eth_getBlockByNumber',[tag,false])));
 if(after.some(block=>block?.hash!==anchors[0].hash)||result.blockHash!==anchors[0].hash||result.block!==height||
   (await Promise.all(providers.map(p=>p.send('eth_chainId',[])))).some(id=>id!=='0x61'))throw Error('Preflight anchor changed');
 console.log(JSON.stringify({...result,confirmationDepthAtStart:12,broadcast:false},null,2));
}finally{providers.forEach(p=>p.destroy());}
