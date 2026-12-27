import {Interface,getAddress} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {restoreNote,h,field,F} from '../../packages/sdk/src/notes.js';
import {issuerSnapshot} from '../../packages/sdk/src/issuer.js';
import {connectWallet,submitDirect} from '../../packages/sdk/src/transactions.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id),iface=new Interface(abi);let prepared,busy=false,downloaded=false;const builtEntries=[];
const json=async(file,max)=>{if(!file||file.size>max)throw Error();return JSON.parse(await file.text());};
function details(rows){el('issuer-details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('issuer-details').append(dt,dd);}}
function reset(){prepared=undefined;downloaded=false;el('download').disabled=true;el('publish').disabled=true;el('issuer-details').replaceChildren();}
for(const id of ['issuer-manifest','entries','entries-source'])el(id).addEventListener('input',reset);
function entrySource(){const imported=el('entries-source').value==='file';el('entries-field').hidden=!imported;el('entries').required=imported;}
el('entries-source').addEventListener('change',entrySource);entrySource();
function renderEntries(){
 const list=el('entry-list');list.replaceChildren();
 for(const [index,entry] of builtEntries.entries()){
  const item=document.createElement('li'),label=document.createElement('span'),remove=document.createElement('button');
  label.textContent=['Liquidity','Builder','Supporter','Legacy holder'][entry.role]+' · expires '+new Date(Number(entry.expires)*1000).toUTCString()+' · commitment '+entry.issuance;
  remove.type='button';remove.textContent='Remove';remove.setAttribute('aria-label','Remove entry '+String(index+1));remove.onclick=()=>{if(busy)return;builtEntries.splice(index,1);reset();renderEntries();};item.append(label,document.createTextNode(' '),remove);list.append(item);
 }
 el('entry-status').textContent=builtEntries.length?String(builtEntries.length)+' of 16 entries added locally.':'No entries added.';
}
el('entry-form').onsubmit=event=>{event.preventDefault();if(busy){el('entry-status').textContent='Wait for the issuer action to finish.';return;}try{
 const issuance=el('entry-commitment').value.trim(),role=Number(el('entry-role').value),time=Date.parse(el('entry-expiry').value),expires=Math.floor(time/1000);
 if(!/^[1-9][0-9]{0,76}$/.test(issuance)||BigInt(issuance)>=F||!Number.isInteger(role)||role<0||role>3||!Number.isSafeInteger(expires)||expires<=Math.floor(Date.now()/1000)||builtEntries.length>=16)throw Error();
 const entry={issuance,role,expires:String(expires)};
 if(builtEntries.some(x=>x.issuance===entry.issuance&&x.role===entry.role&&x.expires===entry.expires))throw Error();
 builtEntries.push(entry);reset();renderEntries();el('entry-commitment').value='';
 }catch{el('entry-status').textContent='Could not add this entry. Check the commitment, future expiry, duplicates and 16-entry limit.';}};
el('request-form').onsubmit=async event=>{
 event.preventDefault();try{
  const manifest=await json(el('request-manifest').files[0],250000),envelope=await json(el('request-note').files[0],140000);
  if(manifest.chainId!==97||typeof manifest.policy!=='string')throw Error();
  const policy=field(BigInt(manifest.policy)),note=await restoreNote(envelope,el('request-password').value,policy);
  el('request-status').textContent='Issuance commitment for this round: '+String(h(10,policy,note.holder))+'. Share this value only with your authorized issuer.';
 }catch{el('request-status').textContent='Unable to open the note for this manifest. Check the file and passphrase.';}
 finally{el('request-password').value='';}
};
el('issuer-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;reset();for(const control of event.target.elements)control.disabled=true;
 try{
  const manifest=await json(el('issuer-manifest').files[0],250000),entries=el('entries-source').value==='builder'?builtEntries.map(entry=>({...entry})):await json(el('entries').files[0],12000);
  if(manifest.chainId!==97||!Array.isArray(entries)||entries.length<1||entries.length>16)throw Error();
  const wallet=await connectWallet(window.ethereum),snapshot=await readRound(wallet.provider,abi,manifest.launcher,manifest);
  if(wallet.address!==getAddress(snapshot.issuer)||snapshot.phase!==0||snapshot.timestamp>=snapshot.cutoff)throw Error();
  const {leaves,root}=issuerSnapshot(snapshot.policy,snapshot.cutoff,entries);prepared={manifest,wallet,snapshot,root,leaves};
  details([['Network','BNB Smart Chain Testnet (97)'],['Launcher',getAddress(manifest.launcher)],['Issuer',wallet.address],['Credential count',String(leaves.length)],['New public root',String(root)],['Snapshot block',String(snapshot.height)]]);
  el('issuer-status').textContent='Snapshot prepared. Download and make the complete list available before publishing.';el('download').disabled=false;
 }catch{el('issuer-status').textContent='Could not prepare the snapshot. Check the manifest, entries, issuer account and round state. No transaction was sent.';}
 finally{for(const control of event.target.elements)control.disabled=false;busy=false;}
};
el('download').onclick=()=>{if(!prepared)return;const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(prepared.leaves.map(String))],{type:'application/json'}));link.download='convene-credentials.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);downloaded=true;el('publish').disabled=false;el('issuer-status').textContent='Snapshot download created. Make it available to participants before publishing.';};
el('publish').onclick=async()=>{
 if(!prepared||!downloaded||busy)return;busy=true;el('publish').disabled=true;el('download').disabled=true;const item=prepared;prepared=undefined;
 try{const current=await readRound(item.wallet.provider,abi,item.manifest.launcher,item.manifest);
  if(current.policy!==item.snapshot.policy||current.phase!==0||current.timestamp>=current.cutoff||current.issuerRoot!==item.snapshot.issuerRoot)throw Error();
  await submitDirect(item.wallet,{chainId:97,to:getAddress(item.manifest.launcher),data:iface.encodeFunctionData('publishRoot',[item.root]),value:0n},{onUpdate:update=>{const labels={awaiting_signature:'Review the root in your wallet.',pending:'Pending. Waiting for confirmations.',confirmed:'Confirmed at the requested depth. Reorganizations remain possible.',orphaned:'The confirming block changed. Check the chain.',reverted:'The transaction reverted.'};el('issuer-status').textContent=labels[update.state]??'Checking transaction…';if(update.hash)details([['Transaction hash',update.hash],['Public root',String(item.root)]]);}});
 }catch{el('issuer-status').textContent='The root was not confirmed. Check wallet history and the round before retrying.';}
 finally{busy=false;}
};
