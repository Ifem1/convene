// Read-only independent reconstruction of the synthetic Testnet failure journey.
import {readFile,writeFile} from 'node:fs/promises';
import {JsonRpcProvider,Contract,Interface,getAddress,keccak256} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {PORTAL} from '../packages/sdk/src/protocol.js';
import {readRound} from '../packages/sdk/src/snapshot.js';
const provider=new JsonRpcProvider(process.env.CONVENE_TESTNET_RPC??'http://127.0.0.1:18549',97,{staticNetwork:true,cacheTimeout:-1});
if(await provider.send('eth_chainId',[])!=='0x61')throw Error('Wrong network');
const evidence=JSON.parse(await readFile('evidence/deployments/testnet-cancellation.json'));
const config=JSON.parse(await readFile('evidence/deployments/testnet-configuration.json'));
const contracts=JSON.parse(await readFile('evidence/deployments/testnet-contracts.json'));
if(!evidence.completed)throw Error('Scenario incomplete');
const slot='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const portalImplementation=getAddress('0x'+(await provider.getStorage(PORTAL,slot)).slice(-40));
if(portalImplementation!==getAddress('0x1918b818cb7b175b23e643660da77ca827b74d14'))throw Error('Portal implementation changed');
const libraries=contracts.transactions.filter(x=>['Partner','RelationsLib','ZKTranscriptLib'].includes(x.name)).map(x=>getAddress(x.predicted));
const addresses=[PORTAL,portalImplementation,config.factory,config.implementation,config.hasher,...config.suite,...libraries,evidence.launcher];
const runtime={};for(const address of addresses){const code=await provider.getCode(address);if(code==='0x')throw Error('Code missing');runtime[getAddress(address)]=keccak256(code);}
if(runtime[getAddress(PORTAL)]!=='0xf5a9ead14a31547414737df131df22891bd5f2ddd144196d8c99b6c2c5cb8a73'||runtime[portalImplementation]!=='0x0daea055c1425bf1cc579ad62fcb8520463a6aff73163f5322916d4f544cbbe9'||runtime[getAddress(config.implementation)]!==config.implementationRuntimeHash)throw Error('Pinned code mismatch');
for(const item of contracts.transactions){if(runtime[getAddress(item.predicted)]&&runtime[getAddress(item.predicted)]!==item.runtimeHash)throw Error('Deployment code changed');}
const manifest={chainId:97,launcher:getAddress(evidence.launcher),factory:getAddress(config.factory),implementation:getAddress(config.implementation),portalImplementation,libraries,policy:evidence.policy,runtime};
const snapshot=await readRound(provider,abi,manifest.launcher,manifest);
const round=new Contract(manifest.launcher,abi,provider),withdraw=evidence.transactions.find(t=>t.name==='recover unenrolled funding');
const [receipt,tx,principal,balance]=await Promise.all([provider.getTransactionReceipt(withdraw.hash),provider.getTransaction(withdraw.hash),round.principal(0),provider.getBalance(manifest.launcher)]);
if(!receipt||receipt.status!==1||snapshot.phase!==5||principal!==0n||balance!==0n||snapshot.deposits[0].length!==1)throw Error('Unexpected state');
const iface=new Interface(abi),parsed=iface.parseTransaction({data:tx.data}),marker=parsed.args[0].inputs[3];
if(parsed.name!=='reclaim'||!await round.usedFunding(marker))throw Error('Funding marker mismatch');
const paid=receipt.logs.filter(x=>getAddress(x.address)===manifest.launcher).map(x=>{try{return iface.parseLog(x)}catch{return null}}).find(x=>x?.name==='Paid');
if(!paid||paid.args.amount!==1000000000000000n||getAddress(paid.args.recipient)!==getAddress(tx.from))throw Error('Refund event mismatch');
// Await filesystem writes explicitly before terminating the provider.
await Promise.all([writeFile('evidence/deployments/testnet-cancellation-manifest.json',JSON.stringify(manifest,null,2)+'\n'),writeFile('evidence/deployments/testnet-cancellation-verified.json',JSON.stringify({chainId:97,launcher:manifest.launcher,snapshotBlock:snapshot.height,snapshotHash:snapshot.hash,phase:snapshot.phase,principal:String(principal),balance:String(balance),refundHash:withdraw.hash,refundWei:String(paid.args.amount),fundingMarkerConsumed:true},null,2)+'\n')]);
console.log('PASS: registered launcher, code pins, canonical snapshot, consumed funding marker and exact refund');provider.destroy();
