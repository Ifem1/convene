import {BrowserProvider,getBytes} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {inspectDisclosure} from '../../packages/sdk/src/disclosure.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id);let busy=false;
async function json(file,max){if(!file||file.size>max)throw Error();return JSON.parse(await file.text());}
function details(rows){el('details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('details').append(dt,dd);}}
function verify(record){return new Promise((resolve,reject)=>{const worker=new Worker('/prover.js',{type:'module'}),timer=setTimeout(()=>{worker.terminate();reject(Error());},120000);worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error());};worker.onmessage=({data})=>{clearTimeout(timer);worker.terminate();data.error?reject(Error()):resolve();};worker.postMessage({kind:'disclose',record});});}
el('verify-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;for(const control of event.target.elements)control.disabled=true;el('details').replaceChildren();
 try{
  const manifest=await json(el('manifest').files[0],250000),receipt=await json(el('receipt').files[0],50000);
  if(!window.ethereum||await window.ethereum.request({method:'eth_chainId'})!=='0x61')throw Error();
  const provider=new BrowserProvider(window.ethereum,'any'),snapshot=await readRound(provider,abi,manifest.launcher,manifest),latest=await provider.getBlock('latest');
  if(!latest)throw Error();const scope=inspectDisclosure(receipt,manifest,BigInt(latest.timestamp));
  if(snapshot.phase<4||scope.root!==snapshot.outcome||scope.branch>1n||scope.bucket>1n||(snapshot.phase===5&&scope.branch!==0n))throw Error();
  await verify({proof:getBytes(receipt.proof),publicInputs:receipt.publicInputs});
  details([['Recipient',receipt.audience],['Purpose',receipt.purpose],['Challenge',receipt.challenge],['Expiry (UTC)',new Date(Number(scope.expiry)*1000).toUTCString()],['Outcome root',String(scope.root)],['Snapshot block',String(snapshot.height)]]);
  el('status').textContent='Proof and scope verified for the recorded outcome root. This does not prove identity or an unspent entitlement.';
 }catch{el('status').textContent='Verification could not be completed. Check the manifest, network, scope, expiry and disclosure file.';}
 finally{for(const control of event.target.elements)control.disabled=false;busy=false;}
};
