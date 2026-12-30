import {BrowserProvider,getBytes} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {inspectDisclosure,disclosureRequest} from '../../packages/sdk/src/disclosure.js';
import {saveDisclosureRequest,consumeDisclosureRequest} from './disclosure-store.js';
import {F} from '../../packages/sdk/src/notes.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id);let busy=false;
async function json(file,max){if(!file||file.size>max)throw Error();return JSON.parse(await file.text());}
function details(rows){el('details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('details').append(dt,dd);}}
function verify(record){return new Promise((resolve,reject)=>{const worker=new Worker('/prover.js',{type:'module'}),timer=setTimeout(()=>{worker.terminate();reject(Error());},120000);worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error());};worker.onmessage=({data})=>{clearTimeout(timer);worker.terminate();data.error?reject(Error()):resolve();};worker.postMessage({kind:'disclose',record});});}
el('request-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;for(const control of event.target.elements)control.disabled=true;
 try{
  let challenge;do{const bytes=crypto.getRandomValues(new Uint8Array(32));challenge='0x'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}while(BigInt(challenge)===0n||BigInt(challenge)>=F);
  const now=BigInt(Math.floor(Date.now()/1000)),hours=Number(el('request-hours').value);
  if(![1,24,168].includes(hours))throw Error();
  const request=disclosureRequest({launcher:el('request-launcher').value.trim(),audience:el('request-audience').value.trim(),purpose:el('request-purpose').value,challenge,expiry:now+BigInt(hours)*3600n},now);
  await saveDisclosureRequest(request);
  const url=URL.createObjectURL(new Blob([JSON.stringify(request,null,2)+'\n'],{type:'application/json'})),link=document.createElement('a');
  link.href=url;link.download='convene-disclosure-request.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
  el('request-status').textContent='Request saved in this browser and downloaded. Share it with the participant.';
 }catch{el('request-status').textContent='Request could not be created. Check the addresses, purpose and browser storage.';}
 finally{for(const control of event.target.elements)control.disabled=false;busy=false;}
};
el('verify-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;for(const control of event.target.elements)control.disabled=true;el('details').replaceChildren();
 try{
  const manifest=await json(el('manifest').files[0],250000),receipt=await json(el('receipt').files[0],50000);
  if(!window.ethereum||await window.ethereum.request({method:'eth_chainId'})!=='0x61')throw Error();
  const provider=new BrowserProvider(window.ethereum,'any'),snapshot=await readRound(provider,abi,manifest.launcher,manifest),latest=await provider.getBlock('latest');
  if(!latest)throw Error();const scope=inspectDisclosure(receipt,manifest,BigInt(latest.timestamp));
  if(snapshot.phase<4||scope.root!==snapshot.outcome||scope.branch>1n||scope.bucket>1n||(snapshot.phase===5&&scope.branch!==0n))throw Error();
  await verify({proof:getBytes(receipt.proof),publicInputs:receipt.publicInputs});
  const [after,anchor]=await Promise.all([
   window.ethereum.request({method:'eth_getBlockByNumber',params:['latest',false]}),
   window.ethereum.request({method:'eth_getBlockByNumber',params:['0x'+snapshot.height.toString(16),false]})]);
  if(!after||typeof after.timestamp!=='string'||!/^0x[0-9a-f]+$/i.test(after.timestamp)||anchor?.hash!==snapshot.hash||await window.ethereum.request({method:'eth_chainId'})!=='0x61')throw Error();
  const afterTime=BigInt(after.timestamp);if(afterTime<BigInt(latest.timestamp))throw Error();
  inspectDisclosure(receipt,manifest,afterTime);
  await consumeDisclosureRequest(receipt,afterTime);
  details([['Recipient',receipt.audience],['Purpose',receipt.purpose],['Challenge',receipt.challenge],['Expiry (UTC)',new Date(Number(scope.expiry)*1000).toUTCString()],['Outcome root',String(scope.root)],['Snapshot block',String(snapshot.height)]]);
  el('status').textContent='Proof verified and the matching request consumed in this browser. This does not prove identity or an unspent entitlement.';
 }catch{el('status').textContent='Verification could not be completed. Check the manifest, network, scope, expiry and disclosure file. The request must be unused and created in this browser.';}
 finally{for(const control of event.target.elements)control.disabled=false;busy=false;}
};
