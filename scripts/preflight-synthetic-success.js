// Read-only, synthetic launch planning. No keys, witnesses or transactions.
// Example: CONVENE_TESTNET_RPC=http://127.0.0.1:18549 node scripts/preflight-synthetic-success.js
import {readFile} from 'node:fs/promises';
import {Contract,JsonRpcProvider,getAddress,keccak256} from 'ethers';
import {PORTAL,policyData} from '../packages/sdk/src/protocol.js';
import {syntheticSuccessBudget} from '../packages/policy/src/launch-budget.js';
const rpc=process.env.CONVENE_TESTNET_RPC;if(!rpc)throw Error('Set a chain-97 RPC URL');
const p=new JsonRpcProvider(rpc,97,{staticNetwork:true,cacheTimeout:-1,batchMaxCount:8});
const pins=JSON.parse(await readFile('evidence/deployments/testnet-cancellation-manifest.json','utf8'));
const deployment=JSON.parse(await readFile('evidence/deployments/testnet-configuration.json','utf8'));
const receipts=JSON.parse(await readFile('evidence/deployments/testnet-contracts.json','utf8'));
const ZERO='0x0000000000000000000000000000000000000000',SLOT='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
try{
 if(await p.send('eth_chainId',[])!=='0x61'||pins.chainId!==97||receipts.chainId!==97)throw Error('Wrong chain');
 const requested=process.env.CONVENE_PREFLIGHT_BLOCK;
 if(requested!==undefined&&!/^(0|[1-9][0-9]*)$/.test(requested))throw Error('Invalid preflight block');
 const height=requested===undefined?'latest':Number(requested);if(typeof height==='number'&&!Number.isSafeInteger(height))throw Error('Invalid preflight block');
 const block=await p.getBlock(height);if(!block?.hash)throw Error('Missing block');const blockTag=block.number;
 const code=await Promise.all(Object.entries(pins.runtime).map(async([address,expected])=>{
  const actual=await p.getCode(address,blockTag);if(actual==='0x'||keccak256(actual)!==expected)throw Error('Runtime pin mismatch');return address;
 }));
 const storage=await p.getStorage(PORTAL,SLOT,blockTag);
 if(getAddress('0x'+storage.slice(-40))!==getAddress(pins.portalImplementation))throw Error('Portal implementation changed');
 const factory=new Contract(deployment.factory,['function implementation() view returns(address)','function hasher() view returns(address)','function legacy() view returns(address)','function trustee() view returns(address)','function suite(uint256) view returns(address)'],p);
 const [implementation,hasher,legacy,trustee,...suite]=await Promise.all([factory.implementation({blockTag}),factory.hasher({blockTag}),factory.legacy({blockTag}),factory.trustee({blockTag}),...Array.from({length:6},(_,i)=>factory.suite(i,{blockTag}))]);
 if(getAddress(implementation)!==getAddress(deployment.implementation)||getAddress(hasher)!==getAddress(deployment.hasher)||getAddress(legacy)!==getAddress(deployment.legacy)||getAddress(trustee)!==getAddress(deployment.trustee)||suite.some((x,i)=>getAddress(x)!==getAddress(deployment.suite[i])))throw Error('Factory configuration changed');
 const portal=new Contract(PORTAL,['function launchQuoteConfig(uint8,address) view returns(bool,uint256)','function launcherFactoryMultiplier(address) view returns(bool,uint16)','function newLauncher(address,bytes) payable returns(address)'],p);
 const [quote,config,balance,gasPrice]=await Promise.all([portal.launchQuoteConfig(0,ZERO,{blockTag}),portal.launcherFactoryMultiplier(deployment.factory,{blockTag}),p.getBalance(receipts.deployer,blockTag),p.send('eth_gasPrice',[])]);
 if(!quote[0]||quote[1]===0n)throw Error('Native quote disabled or missing price');
 const multiplier=config[0]?BigInt(config[1]):10000n;
 const budget=syntheticSuccessBudget({priceUsdWad:quote[1],multiplierBps:multiplier,deployerBalanceWei:balance});
 const c={name:'Convene Synthetic Preflight',symbol:'CVP',meta:'ipfs://convene-test',salt:'0x'+(0x16ce92b).toString(16).padStart(64,'0'),issuer:receipts.deployer,legacy:deployment.legacy,trustee:deployment.trustee,unit:budget.unitWei,legacyUnit:10n**15n,allocation:1250n*10n**18n,conversion:1250n*10n**18n,floor:budget.acceptedWei,enrollment:BigInt(block.timestamp)+3600n,cutoff:BigInt(block.timestamp)+7200n,window:3600,minima:[2,1,0,3],batch:3,authority:'0x'+'00'.repeat(31)+'01'};
 let registrationSimulation='passed';try{await portal.newLauncher.staticCall(deployment.factory,policyData(c),{from:receipts.deployer,blockTag});}catch{registrationSimulation='failed';}
 const last=await p.send('eth_getBlockByNumber',['0x'+blockTag.toString(16),false]);
 if(last?.hash!==block.hash||await p.send('eth_chainId',[])!=='0x61')throw Error('Snapshot changed');
 const out={chainId:97,block:blockTag,blockHash:block.hash,blockTimestamp:block.timestamp,portal:PORTAL,factory:deployment.factory,pinnedRuntimeCount:code.length,quoteEnabled:quote[0],quotePriceUsdWad:String(quote[1]),multiplierConfigured:config[0],multiplierRawBps:String(config[1]),effectiveAssumedMultiplierBps:String(multiplier),deployer:receipts.deployer,deployerBalanceWei:String(balance),gasPriceWei:String(BigInt(gasPrice)),registrationSimulation,
  scenario:'Five native seats, three 0.001-WBNB legacy seats, one prefunded native replacement, 99% pool allocation; same-host synthetic actors.',
  budget:Object.fromEntries(Object.entries(budget).map(([k,v])=>[k,String(v)])),
  limitations:'Read-only indicative arithmetic using the documented 750 USD creation floor. Excludes gas and assumes an unenabled multiplier configuration uses the 1x default. The multiplierConfigured field does not establish factory permissions. Registration simulation is not a live token launch or settlement simulation, a quote guarantee, or authorization to fund. Partner state, price, permissions, salt, wallet balances and gas may change. Independently recheck all conditions and recovery before funding.'};
 console.log(JSON.stringify(out,null,2));
}finally{p.destroy();}
