import {Contract,getAddress,getCreate2Address,keccak256,parseEther} from 'ethers';
import {PORTAL,policyData,policyDomain} from '../../packages/sdk/src/protocol.js';
import {connectWallet,submitDirect} from '../../packages/sdk/src/transactions.js';
import deployment from '../../evidence/deployments/testnet-configuration.json' with {type:'json'};
import receipts from '../../evidence/deployments/testnet-contracts.json' with {type:'json'};
const el=id=>document.getElementById(id),ZERO='0x0000000000000000000000000000000000000000',ZERO32='0x'+'00'.repeat(32);
const PORTAL_HASH='0xf5a9ead14a31547414737df131df22891bd5f2ddd144196d8c99b6c2c5cb8a73',IMPL_HASH='0x0daea055c1425bf1cc579ad62fcb8520463a6aff73163f5322916d4f544cbbe9',IMPL='0x1918b818Cb7B175B23E643660dA77ca827b74d14',SLOT='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const portalAbi=['function newLauncher(address,bytes) payable returns(address)','function getLauncher(address) view returns(address)','function launchQuoteConfig(uint8,address) view returns(bool,uint256)','function launcherFactoryMultiplier(address) view returns(bool,uint16)','event FlapNewLauncherCreated(address launcher,address factory,address creator,string description)'];
let prepared,manifest,busy=false,saltWorker;
el('mine').onclick=()=>{
 if(saltWorker){saltWorker.postMessage('cancel');saltWorker.terminate();saltWorker=undefined;el('mine').textContent='Find a salt locally';el('salt-status').textContent='Search stopped.';return;}
 saltWorker=new Worker('/salt-worker.js',{type:'module'});el('mine').textContent='Stop search';el('salt-status').textContent='Searching on this device…';
 saltWorker.onerror=()=>{saltWorker?.terminate();saltWorker=undefined;el('mine').textContent='Find a salt locally';el('salt-status').textContent='Search failed. You can enter a verified salt.';};
 saltWorker.onmessage=({data})=>{if(data.salt){el('salt').value=data.salt;reset();el('salt-status').textContent='Found after '+data.tried.toLocaleString()+' attempts. Predicted token: '+data.predicted+'. Confirm current Flap configuration before funding.';saltWorker.terminate();saltWorker=undefined;el('mine').textContent='Find a salt locally';}else if(data.error){saltWorker.terminate();saltWorker=undefined;el('mine').textContent='Find a salt locally';el('salt-status').textContent='Search exhausted. Try again.';}else el('salt-status').textContent='Checked '+data.tried.toLocaleString()+' candidates on this device…';};
 saltWorker.postMessage('start');
};
function reset(){prepared=undefined;manifest=undefined;el('accept').checked=false;el('accept').disabled=true;el('submit').disabled=true;el('download').disabled=true;el('details').replaceChildren();}
for(const input of el('create-round').elements)input.addEventListener('input',reset);
function legacyFields(){const active=el('legacy').value==='synthetic';el('legacy-fields').hidden=!active;for(const id of ['legacy-unit','conversion','authority'])el(id).required=active;}
el('legacy').addEventListener('change',legacyFields);legacyFields();el('accept').onchange=()=>el('submit').disabled=!(prepared&&el('accept').checked);
function details(rows){el('details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('details').append(dt,dd);}}
async function codePins(provider){
 if(await provider.send('eth_chainId',[])!=='0x61')throw Error();
 const code=await provider.getCode(PORTAL),word=await provider.getStorage(PORTAL,SLOT),impl=getAddress('0x'+word.slice(-40));
 if(keccak256(code)!==PORTAL_HASH||impl!==IMPL||keccak256(await provider.getCode(impl))!==IMPL_HASH)throw Error();
 const runtime={[getAddress(PORTAL)]:PORTAL_HASH,[IMPL]:IMPL_HASH};
 for(const address of [deployment.factory,deployment.hasher,...deployment.suite,...receipts.transactions.filter(x=>['Partner','RelationsLib','ZKTranscriptLib'].includes(x.name)).map(x=>x.predicted)]){
  const item=receipts.transactions.find(x=>getAddress(x.predicted)===getAddress(address));const actual=await provider.getCode(address);
  if(!item||actual==='0x'||keccak256(actual)!==item.runtimeHash)throw Error();runtime[getAddress(address)]=item.runtimeHash;
 }
 const factory=new Contract(deployment.factory,['function implementation() view returns(address)','function hasher() view returns(address)','function suite(uint256) view returns(address)','function legacy() view returns(address)','function trustee() view returns(address)'],provider);
 const [implementation,hasher,legacy,trustee,...suite]=await Promise.all([factory.implementation(),factory.hasher(),factory.legacy(),factory.trustee(),...Array.from({length:6},(_,i)=>factory.suite(i))]);
 if(getAddress(implementation)!==getAddress(deployment.implementation)||getAddress(hasher)!==getAddress(deployment.hasher)||getAddress(legacy)!==getAddress(deployment.legacy)||getAddress(trustee)!==getAddress(deployment.trustee)||suite.some((v,i)=>getAddress(v)!==getAddress(deployment.suite[i])))throw Error();
 if(keccak256(await provider.getCode(deployment.implementation))!==deployment.implementationRuntimeHash)throw Error();
 runtime[getAddress(deployment.implementation)]=deployment.implementationRuntimeHash;
 return runtime;
}
const seconds=value=>{const t=Date.parse(value);if(!Number.isFinite(t))throw Error();return BigInt(Math.floor(t/1000));};
const nonzero=value=>/^0x[0-9a-fA-F]{64}$/.test(value)&&!/^0x0{64}$/i.test(value);
function config(){
 const legacy=el('legacy').value==='synthetic',salt=el('salt').value.trim(),authority=legacy?el('authority').value.trim():ZERO32;
 const name=el('name').value.trim(),symbol=el('symbol').value.trim(),meta=el('meta').value.trim();
 if(!name||!symbol||new TextEncoder().encode(name).length>48||new TextEncoder().encode(symbol).length>12||new TextEncoder().encode(meta).length>256||!nonzero(salt)||(legacy&&!nonzero(authority)))throw Error();
 const init=keccak256('0x3d602d80600a3d3981f3363d3d373d3d3d363d737777c57ff7dc441c1715b2e36fa581c48b7822225af43d82803e903d91602b57fd5bf3');
 const predicted=getCreate2Address(PORTAL,salt,init);if(!predicted.toLowerCase().endsWith('7777'))throw Error();
 const unit=parseEther(el('unit').value),allocation=parseEther(el('allocation').value),floor=parseEther(el('floor').value),legacyUnit=legacy?parseEther(el('legacy-unit').value):0n,conversion=legacy?parseEther(el('conversion').value):0n;
 const enrollment=seconds(el('enrollment').value),cutoff=seconds(el('cutoff').value),window=Number(el('window').value),batch=Number(el('batch').value),minima=['min-lp','min-builder','min-support','min-legacy'].map(k=>Number(el(k).value));
 if(unit<=0n||unit>=(2n**128n)/8n||allocation<=0n||allocation*8n>=1000000n*10n**18n||floor<=0n||floor>8n*unit||(legacy&&(legacyUnit<=0n||legacyUnit>=2n**128n||conversion<=0n||conversion*8n>=1000000n*10n**18n))||(!legacy&&minima[3]!==0)||!Number.isSafeInteger(window)||window<60||window>4294967295||!Number.isInteger(batch)||batch<3||batch>8||minima.some(x=>!Number.isInteger(x)||x<0||x>8)||minima.reduce((a,b)=>a+b,0)>8||cutoff<=enrollment||cutoff+9n*BigInt(window)>=2n**64n)throw Error();
 return {policy:{name,symbol,meta,salt,issuer:getAddress(el('issuer').value.trim()),legacy:legacy?deployment.legacy:ZERO,trustee:legacy?deployment.trustee:ZERO,unit,legacyUnit,allocation,conversion,floor,enrollment,cutoff,window,minima,batch,authority},predicted};
}
el('create-round').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;reset();for(const x of event.target.elements)x.disabled=true;try{
 const {policy,predicted}=config(),wallet=await connectWallet(window.ethereum),runtime=await codePins(wallet.provider),block=await wallet.provider.getBlock('latest');
 if(!block||policy.enrollment<=BigInt(block.timestamp)||getAddress(policy.issuer)===ZERO||await wallet.provider.getCode(predicted)!=='0x')throw Error();
 const portal=new Contract(PORTAL,portalAbi,await wallet.provider.getSigner(wallet.address));
 const quote=await portal.launchQuoteConfig(0,ZERO),factoryStatus=await portal.launcherFactoryMultiplier(deployment.factory);
 if(!quote[0]||quote[1]===0n)throw Error();
 const data=policyData(policy),launcher=await portal.newLauncher.staticCall(deployment.factory,data);
 const policyHash=policyDomain(launcher,policy,wallet.address);
 prepared={wallet,policy,data,launcher:getAddress(launcher),policyHash,runtime,predicted};
 details([['Creator',wallet.address],['Factory',getAddress(deployment.factory)],['Predicted launcher',getAddress(launcher)],['Policy digest',String(policyHash)],['Token name',policy.name],['Token symbol',policy.symbol],['Metadata URI',policy.meta||'None'],['Predicted token address',predicted],['Issuer',policy.issuer],['Native unit (wei)',String(policy.unit)],['Legacy asset',policy.legacy],['Legacy trustee',policy.trustee],['Legacy unit (base units)',String(policy.legacyUnit)],['Authority digest',policy.authority],['Native allocation (base units)',String(policy.allocation)],['Legacy allocation (base units)',String(policy.conversion)],['Policy quote minimum (wei)',String(policy.floor)],['Required role minima',policy.minima.join(', ')],['Minimum batch',String(policy.batch)],['Deposit close (UTC)',new Date(Number(policy.enrollment)*1000).toUTCString()],['Enrollment cutoff (UTC)',new Date(Number(policy.cutoff)*1000).toUTCString()],['Decision window',String(policy.window)+' seconds'],['Flap quote enabled',String(quote[0])],['Flap native USD price (18 decimals)',String(quote[1])],['Factory enabled',String(factoryStatus[0])],['Factory multiplier (basis points)',String(factoryStatus[1])],['Total token supply','1,000,000 tokens'],['Launch taxes','3% buy / 5% sell for 30 days'],['Fee split','10% burn / 15% liquidity / 75% dividends'],['Participation / relay fee','0']]);
 el('status').textContent='Launcher-registration simulation succeeded. A token launch was not simulated. Review every term and the live Flap floor before creating.';el('accept').disabled=false;
 }catch{el('status').textContent='Could not prepare this policy. Check the fields, salt, wallet network, quote configuration and pinned contracts. No transaction was sent.';}
 finally{for(const x of event.target.elements)x.disabled=false;busy=false;legacyFields();}};
el('submit').onclick=async()=>{if(!prepared||!el('accept').checked||busy)return;busy=true;el('submit').disabled=true;el('accept').disabled=true;const item=prepared;prepared=undefined;try{
 await codePins(item.wallet.provider);const portal=new Contract(PORTAL,portalAbi,await item.wallet.provider.getSigner(item.wallet.address));
 if(getAddress(await portal.newLauncher.staticCall(deployment.factory,item.data))!==item.launcher)throw Error();
 const tx={chainId:97,to:PORTAL,data:portal.interface.encodeFunctionData('newLauncher',[deployment.factory,item.data]),value:0n};
 const receipt=await submitDirect(item.wallet,tx,{confirmations:12,onUpdate:update=>{const labels={awaiting_signature:'Review creation in your wallet.',pending:'Pending. Waiting for 12 block confirmations.',confirmed:'Confirmed at the requested depth. Checking the launcher.',orphaned:'The confirming block changed. Check the chain.',reverted:'Creation reverted.'};el('status').textContent=labels[update.state]??'Checking transaction…';}});
 const created=receipt.logs.filter(log=>getAddress(log.address)===getAddress(PORTAL)).map(log=>{try{return portal.interface.parseLog(log)}catch{return null}}).filter(log=>log?.name==='FlapNewLauncherCreated');
 if(created.length!==1||getAddress(created[0].args.factory)!==getAddress(deployment.factory)||getAddress(created[0].args.creator)!==item.wallet.address)throw Error();
 const actualLauncher=getAddress(created[0].args.launcher);
 if(getAddress(await portal.getLauncher(actualLauncher))!==getAddress(deployment.factory))throw Error();
 const runtime=await codePins(item.wallet.provider),launcherCode=await item.wallet.provider.getCode(actualLauncher);if(launcherCode==='0x')throw Error();runtime[actualLauncher]=keccak256(launcherCode);
 const actualPolicyHash=policyDomain(actualLauncher,item.policy,item.wallet.address);
 manifest={chainId:97,launcher:actualLauncher,factory:getAddress(deployment.factory),implementation:getAddress(deployment.implementation),portalImplementation:IMPL,libraries:receipts.transactions.filter(x=>['Partner','RelationsLib','ZKTranscriptLib'].includes(x.name)).map(x=>getAddress(x.predicted)),policy:String(actualPolicyHash),runtime};
 details([['Launcher',actualLauncher],['Policy digest',String(actualPolicyHash)],['Creation transaction',receipt.hash],['Confirmed block',String(receipt.blockNumber)]]);
 el('status').textContent='Launcher registered on Testnet. Download and independently verify the public manifest before funding.';el('download').disabled=false;
 }catch{el('status').textContent='Creation could not be confirmed. Check wallet history and Portal registration before retrying.';}
 finally{busy=false;}};
el('download').onclick=()=>{if(!manifest)return;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'}));a.download='convene-round-manifest.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);};
