import {parseEther,formatEther} from 'ethers';
import {createNote,backupNote,restoreNote,condition,rights} from '../../packages/sdk/src/notes.js';
import {decision} from '../../packages/sdk/src/protocol.js';
const el=id=>document.getElementById(id);
const tabs=[...document.querySelectorAll('.tabs a[href^="#"]')];
function page(){
  const selected=tabs.find(x=>x.hash===location.hash)||tabs[0];
  for(const tab of tabs){
    el(tab.hash.slice(1)).hidden=tab!==selected;
    if(tab===selected)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange',page);page();
function calculate(event){
  event?.preventDefault();
  try{
    const x=Object.fromEntries(new FormData(el('composer')));
    const n=BigInt(x.native),m=BigInt(x.legacy),unit=parseEther(x.unit),allocation=parseEther(x.allocation);
    const legacyUnit=parseEther(x.unitLegacy),conversion=parseEther(x.conversion);
    if(n<3n||m<0n||n+m>8n||(m>0n&&m<3n)||BigInt(x.lp)+BigInt(x.builders)>n)throw Error();
    if(unit<=0n||unit>=2n**125n||allocation<=0n||allocation*8n>=parseEther('1000000')||
      (m>0n&&(legacyUnit<=0n||legacyUnit>=2n**128n||conversion<=0n||conversion*8n>=parseEther('1000000'))))throw Error();
    const reserve=n*allocation+m*conversion;
    el('calculation').textContent=[(m?'Successor':'New token')+' · '+(m+n)+' seats',
      formatEther(n*unit)+' tBNB for liquidity',formatEther(parseEther('1000000')-reserve)+' pool tokens',
      formatEther(reserve)+' reserved for claims',formatEther(m*legacyUnit)+' legacy units locked on success'].join('\n');
  }catch{el('calculation').textContent='Check the units, seat counts and supply. Each active class needs 3 seats or more. The total limit is 8.';}
}
el('composer').onsubmit=calculate;
el('composer').oninput=()=>el('calculation').textContent='Recalculate after editing the terms.';
calculate();
let pending=false;
function start(){
  if(pending)return;
  pending=true;
  for(const key of ['generate','check','restore','trace'])el(key).disabled=true;
  const worker=new Worker('/prover.js',{type:'module'});
  return {
    run:data=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error()),120000);
      worker.onmessage=({data})=>{clearTimeout(timer);data.error?reject(Error()):resolve(data)};
      worker.onerror=()=>{clearTimeout(timer);reject(Error())};
      worker.postMessage(data);
    }),
    finish(){worker.terminate();pending=false;for(const key of ['generate','check','restore','trace'])el(key).disabled=false;}
  };
}
let current;
async function generate(note){
  const task=start(); if(!task)return;
  el('note').querySelector('fieldset').disabled=true;el('generate').disabled=true;el('save').disabled=true;current=undefined;
  el('decision').textContent='Loading proof software and checking this decision locally…';
  try{
    const seats=[0,0,1,2,2,3,3,3].map(role=>({role,bucket:Number(role===3)}));
    Object.assign(seats[3],{...rights(note),revision:0,condition:condition(note,3)});
    const params=decision({policy:note.policy,launcher:97n,frozen:123n,mask:255,answered:0,pass:0,unit:parseEther('2'),seats},note,3);
    const time=performance.now();
    const proof=await task.run({kind:'decision',params});
    current=note;
    el('save').disabled=false;
    el('decision').textContent=(params.result?'Stay in this pass':'Leave this pass')+' · Proof verified locally\n'+proof.proof.length.toLocaleString()+' bytes · '+((performance.now()-time)/1000).toFixed(1)+' seconds\nNo transaction sent.';
  }catch{el('decision').textContent='The local proof did not verify. Check your connection and browser memory, then try again.';}
  finally{el('note').querySelector('fieldset').disabled=false;task.finish();}
}
const names=['lp','builders','supporters','legacy'];
el('note').onsubmit=async event=>{
  event.preventDefault();
  try{
    const x=Object.fromEntries(new FormData(event.target));
    await generate(createNote(4242n,0,names.map(k=>Number(x[k])),parseEther(x.minimum)));
  }catch{el('decision').textContent='Enter valid nonnegative units and whole seat counts from 0 to 8.';}
};
el('note').oninput=()=>{current=undefined;el('save').disabled=true;el('decision').textContent='Terms changed. Generate a new note to check them.';};
el('save').onclick=async()=>{
  try{
    const envelope=await backupNote(current,el('password').value);
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(envelope)],{type:'application/json'}));
    link.download='convene-synthetic-note.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),3000);
    el('recovery').textContent='Encrypted export created. Check the downloaded file before leaving.';
  }catch{el('recovery').textContent='Use a strong passphrase with at least 12 characters.';}
  finally{el('password').value='';}
};
el('restore').onchange=async event=>{
  try{
    const file=event.target.files[0];if(!file||file.size>140000)throw Error();
    const note=await restoreNote(JSON.parse(await file.text()),el('password').value,4242n);
    const form=el('note');
    names.forEach((k,i)=>form.elements[k].value=note.thresholds[i]);
    form.elements.minimum.value=formatEther(note.minimum);
    el('recovery').textContent='Note authenticated. Rechecking its proof.';
    el('password').value='';
    await generate(note);
  }catch{el('recovery').textContent='Unable to authenticate this studio note. Check the file and passphrase.';}
  finally{event.target.value='';el('password').value='';}
};
const scenarios={
 success:'Eight holders clear. One replacement consent, eight allocation claims, one departing-owner refund and one unused deposit recovery are included.',
 cascade:'A missing liquidity provider removes the builder first. The other six then leave together. No launch.',
 withheld:'One of eight required decisions arrives. The contract cancels at the deadline. Check the enrollment, available decision and refund proofs.',
 worst:'One seat leaves per pass. The eight passes require 36 decisions. The empty result cancels the round.'
};
const labels={enroll:'Funded enrollment',decision:'Clearing decisions',redeem:'Claims and refunds',consent:'Replacement consent',reclaim:'Unused deposit',disclose:'Scoped disclosure'};
function reset(){
  el('scenario').textContent=scenarios[el('trace').value];el('checks').replaceChildren();el('progress').value=0;
  el('progress-title').textContent='Ready to check';el('progress-text').textContent='Start a local check of the selected records.';
}
el('trace').onchange=reset;reset();
el('check').onclick=async()=>{
  const task=start();if(!task)return;
  reset();
  const trace=el('trace').value;
  el('progress-title').textContent='Checking records…';
  el('progress-text').textContent='Loading verification keys and proof software. Keep this tab open.';
  try{
    const data=await (await fetch('/records.json',{credentials:'omit',redirect:'error'})).arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==RECORDS_HASH)throw Error();
    const {sets,records}=JSON.parse(new TextDecoder().decode(data));
    const files=sets[trace], progress=el('progress');
    progress.max=files.length;
    const lines={},counts={};
    for(const name of files){
      const {kind,publicInputs,bytes}=records[name];
      const proof=Uint8Array.from(atob(bytes),x=>x.charCodeAt(0));
      await task.run({kind,record:{proof,publicInputs}});
      if(!lines[kind]){
        counts[kind]=0;lines[kind]=document.createElement('div');el('checks').append(lines[kind]);
      }
      lines[kind].textContent='✓ '+labels[kind]+' · '+(++counts[kind]);
      progress.value++;
      el('progress-text').textContent=progress.value+' of '+files.length+' proof records verified locally.';
    }
    el('progress-title').textContent='Proof checks passed';
  }catch{el('progress-title').textContent='Check incomplete';el('progress-text').textContent='Verification failed or a file was unavailable. No transaction was submitted.';}
  finally{el('note').querySelector('fieldset').disabled=false;task.finish();}
};
