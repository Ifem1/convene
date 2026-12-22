import {getAddress,Interface,parseEther} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {createNote,backupNote,restoreNote,funding} from '../../packages/sdk/src/notes.js';
import {connectWallet,submitDirect} from '../../packages/sdk/src/transactions.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const iface=new Interface(abi),erc20=new Interface(['function approve(address,uint256) returns(bool)']);
const el=id=>document.getElementById(id);let prepared,busy=false,downloaded=false;
const setEnabled=()=>{el('fund').disabled=!prepared||!downloaded||!el('saved').checked||busy;};
const clear=()=>{prepared=undefined;downloaded=false;el('saved').checked=false;el('saved').disabled=true;el('download').disabled=true;el('fund').disabled=true;el('details').replaceChildren();};
for(const id of ['manifest','source','existing-note','bucket','lp','builder','support','legacy','minimum','password'])el(id).addEventListener('input',clear);
el('saved').onchange=setEnabled;
function noteSource(){const restored=el('source').value==='restore';el('existing-note-field').hidden=!restored;el('existing-note').required=restored;el('conditions').hidden=restored;for(const input of el('conditions').querySelectorAll('input'))input.required=!restored;}
el('source').addEventListener('change',noteSource);noteSource();
function details(rows){el('details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('details').append(dt,dd);}}
el('create-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;clear();for(const control of event.target.elements)control.disabled=true;
 try{
  const file=el('manifest').files[0];if(!file||file.size>250000)throw Error();
  const manifest=JSON.parse(await file.text());if(manifest.chainId!==97)throw Error();
  const wallet=await connectWallet(window.ethereum),snapshot=await readRound(wallet.provider,abi,manifest.launcher,manifest);
  if(snapshot.phase!==0||snapshot.timestamp>=snapshot.enrollment)throw Error();
  const bucket=Number(el('bucket').value),thresholds=['lp','builder','support','legacy'].map(k=>Number(el(k).value));
  let note;
  if(el('source').value==='restore'){
    const noteFile=el('existing-note').files[0];if(!noteFile||noteFile.size>140000)throw Error();
    note=await restoreNote(JSON.parse(await noteFile.text()),el('password').value,snapshot.policy);
    if(note.bucket!==bucket)throw Error();
  }else note=createNote(snapshot.policy,bucket,thresholds,parseEther(el('minimum').value));
  const encrypted=await backupNote(note,el('password').value);el('password').value='';
  const asset=bucket===0?'tBNB':getAddress(snapshot.legacy),amount=bucket===0?snapshot.unit:snapshot.legacyUnit;
  if(amount<=0n||(bucket===1&&asset==='0x0000000000000000000000000000000000000000'))throw Error();
  prepared={wallet,snapshot,manifest,bucket,leaf:funding(note).leaf,amount,asset,encrypted};
  details([['Network','BNB Smart Chain Testnet (97)'],['Launcher',getAddress(manifest.launcher)],['Policy digest',String(snapshot.policy)],['Token',snapshot.name+' ('+snapshot.symbol+')'],['Metadata URI',snapshot.meta||'None'],['Flap salt',snapshot.salt],['Deposit sender',wallet.address],['Asset',asset],['Amount in base units',String(amount)],['Issuer',snapshot.issuer],['Current credential root',String(snapshot.issuerRoot)],['Required role minima',snapshot.minima.join(', ')],['Minimum native quote (wei)',String(snapshot.floor)],['Minimum class batch',String(snapshot.batch)],['Native allocation per seat (base units)',String(snapshot.allocation)],['Legacy asset',snapshot.legacy],['Legacy unit (base units)',String(snapshot.legacyUnit)],['Legacy allocation per seat (base units)',String(snapshot.conversion)],['Legacy trustee',snapshot.trustee],['Legacy authority digest',snapshot.authority],['Deposit closes (UTC)',new Date(Number(snapshot.enrollment)*1000).toUTCString()],['Enrollment cutoff (UTC)',new Date(Number(snapshot.cutoff)*1000).toUTCString()],['Decision window',String(snapshot.window)+' seconds'],['Total token supply','1,000,000 tokens'],['Launch taxes','3% buy / 5% sell for 30 days'],['Fee split','10% burn / 15% liquidity / 75% dividends'],['Participation / relay fee','0'],['Snapshot block',String(snapshot.height)]]);
  el('status').textContent='Encrypted note created locally. Download and store it before funding.';el('download').disabled=false;
 }catch{el('status').textContent='Could not prepare this note. Check the manifest, policy, conditions, passphrase and wallet network. No transaction was sent.';}
 finally{el('password').value='';for(const control of event.target.elements)control.disabled=false;busy=false;setEnabled();}
};
el('download').onclick=()=>{
 if(!prepared)return;const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(prepared.encrypted)],{type:'application/json'}));link.download='convene-note.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);
 downloaded=true;el('saved').disabled=false;el('status').textContent='Encrypted download created. Confirm it is stored safely before funding.';setEnabled();
};
el('fund').onclick=async()=>{
 if(!prepared||busy||!downloaded||!el('saved').checked)return;busy=true;setEnabled();const item=prepared;prepared=undefined;el('download').disabled=true;el('saved').disabled=true;
 try{
  let current=await readRound(item.wallet.provider,abi,item.manifest.launcher,item.manifest);
  if(current.phase!==0||current.timestamp>=current.enrollment||current.policy!==item.snapshot.policy||current.roots[item.bucket]!==item.snapshot.roots[item.bucket])throw Error();
  const onUpdate=update=>{const labels={awaiting_signature:'Review the transaction in your wallet.',pending:'Pending. Waiting for confirmations.',confirmed:'Confirmed at the requested depth. A reorganization can still occur.',orphaned:'The confirming block changed. Check your wallet history.',reverted:'The transaction reverted.'};el('status').textContent=labels[update.state]??'Checking transaction…';if(update.hash)details([['Transaction hash',update.hash],['Launcher',getAddress(item.manifest.launcher)],['Asset',item.asset],['Amount in base units',String(item.amount)]]);};
  if(item.bucket===1){
    const approval={chainId:97,to:item.asset,data:erc20.encodeFunctionData('approve',[item.manifest.launcher,item.amount]),value:0n};
    await submitDirect(item.wallet,approval,{onUpdate});
    current=await readRound(item.wallet.provider,abi,item.manifest.launcher,item.manifest);
    if(current.phase!==0||current.timestamp>=current.enrollment||current.policy!==item.snapshot.policy||current.roots[item.bucket]!==item.snapshot.roots[item.bucket])throw Error();
  }
  const tx={chainId:97,to:getAddress(item.manifest.launcher),data:iface.encodeFunctionData('deposit',[item.bucket,item.leaf]),value:item.bucket===0?item.amount:0n};
  await submitDirect(item.wallet,tx,{onUpdate});
 }catch{el('status').textContent='Funding was not confirmed. Check wallet history before retrying. A legacy token approval may still be active.';}
 finally{busy=false;setEnabled();}
};
