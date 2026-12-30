// Read and warm public contract code on a local chain-97 fork. No public writes.
import {readFile} from 'node:fs/promises';
import {JsonRpcProvider,Wallet,Contract} from 'ethers';
const url=process.env.CONVENE_ANVIL_RPC;
if(!url||!/^http:\/\/(127\.0\.0\.1|localhost):[0-9]+\/?$/.test(url))throw Error('Expected local fork');
const p=new JsonRpcProvider(url,97,{staticNetwork:true,cacheTimeout:-1});let stage='chain';
try{
 const info=await p.send('anvil_nodeInfo',[]);
 if(await p.send('eth_chainId',[])!=='0x61'||Number(info?.environment?.chainId)!==97||!info?.forkConfig?.forkUrl)throw Error('Expected chain-97 fork');
 const prior=JSON.parse(await readFile('evidence/deployments/testnet-cancellation-manifest.json')),deployment=JSON.parse(await readFile('evidence/deployments/testnet-configuration.json'));
 stage='pinned contract code';await Promise.all(Object.keys(prior.runtime).map(address=>p.getCode(address)));
 const wallet=Wallet.createRandom();stage='synthetic balance';await p.send('anvil_setBalance',[wallet.address,'0xde0b6b3a7640000']);
 stage='legacy balance';const token=new Contract(deployment.legacy,['function balanceOf(address) view returns(uint256)'],p);await token.balanceOf(wallet.address);
 console.log(JSON.stringify({environment:'local fork',chainId:97,checkedCodeAddresses:Object.keys(prior.runtime).length,publicWrites:false}));
}catch(error){const detail=String(error.info?.error?.message??''),code=error.info?.error?.code;
 const reason=/missing trie|historical state/i.test(detail)?'historical state unavailable':/403/i.test(detail)?'upstream proxy rejected a method':/timeout/i.test(detail)?'upstream request timed out':/rate|limit|429/i.test(detail)?'upstream rate limit':(Number.isSafeInteger(code)?'RPC error '+code:'RPC or transport error');
 console.error('Fork pin check failed at '+stage+': '+reason);process.exitCode=1;}
finally{p.destroy();}
