import {Interface,getAddress} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {restoreNote,h,tree,field} from '../../packages/sdk/src/notes.js';
import {credential} from '../../packages/sdk/src/protocol.js';
import {connectWallet,submitDirect} from '../../packages/sdk/src/transactions.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id),iface=new Interface(abi);let prepared,busy=false,downloaded=false;
const json=async(file,max)=>{if(!file||file.size>max)throw Error();return JSON.parse(await file.text());};
function details(rows){el('issuer-details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('issuer-details').append(dt,dd);}}
function reset(){prepared=undefined;downloaded=false;el('download').disabled=true;el('publish').disabled=true;el('issuer-details').replaceChildren();}
for(const id of ['issuer-manifest','entries'])el(id).addEventListener('input',reset);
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
  const manifest=await json(el('issuer-manifest').files[0],250000),entries=await json(el('entries').files[0],12000);
  if(manifest.chainId!==97||!Array.isArray(entries)||entries.length<1||entries.length>16)throw Error();
  const wallet=await connectWallet(window.ethereum),snapshot=await readRound(wallet.provider,abi,manifest.launcher,manifest);
  if(wallet.address!==getAddress(snapshot.issuer)||snapshot.phase!==0||snapshot.timestamp>=snapshot.cutoff)throw Error();
  const leaves=entries.map(entry=>{
   if(!entry||Object.keys(entry).sort().join()!=='expires,issuance,role'||typeof entry.issuance!=='string'||!/^[1-9][0-9]{0,76}$/.test(entry.issuance)||!Number.isInteger(entry.role)||entry.role<0||entry.role>3||typeof entry.expires!=='string'||!/^[1-9][0-9]{0,19}$/.test(entry.expires)||BigInt(entry.expires)<snapshot.cutoff)throw Error();
   return credential(snapshot.policy,BigInt(entry.issuance),entry.role,BigInt(entry.expires));
  });
  if(new Set(leaves).size!==leaves.length)throw Error();
  const root=tree(leaves).root;prepared={manifest,wallet,snapshot,root,leaves};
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
