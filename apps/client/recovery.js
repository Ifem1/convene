import {getAddress,keccak256,toUtf8Bytes} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {restoreNote,F} from '../../packages/sdk/src/notes.js';
import {reclaim,redeem,enrollment,decision,disclose} from '../../packages/sdk/src/protocol.js';
import {recoveryCandidate} from '../../packages/sdk/src/recovery-candidate.js';
import {connectWallet,transactionForProof,submitDirect} from '../../packages/sdk/src/transactions.js';
import {disclosureReceipt,disclosureRequest,matchDisclosureRequest} from '../../packages/sdk/src/disclosure.js';
import {publicClassUpperBound} from '../../packages/sdk/src/privacy.js';
import {relayOrigin,prepareRelayRequest,submitRelay,relayStatus,observeRelayTransaction} from '../../packages/sdk/src/relay-client.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id);
let prepared,busy=false,relayOperation;
let disclosure;
const clear=()=>{prepared=undefined;disclosure=undefined;el('send').disabled=true;el('download-proof').hidden=true;el('details').replaceChildren();};
for(const id of ['manifest','note','passphrase','kind','recipient','credentials','role','credential-expiry','slot','purpose','challenge','displaced','disclosure-request'])el(id).addEventListener('input',clear);
function showFields(){const kind=el('kind').value,enrolling=kind==='enroll',deciding=kind==='decision',disclosing=kind==='disclose';el('disclosure-fields').hidden=!disclosing;el('purpose').required=disclosing;el('challenge').required=disclosing;el('recipient-label').textContent=disclosing?'Disclosure recipient':'Receiving address';el('credential-fields').hidden=!enrolling;el('credentials').required=enrolling;el('credential-expiry').required=enrolling;el('slot-field').hidden=!deciding;el('slot').required=deciding;el('recipient-field').hidden=enrolling||deciding;el('recipient').required=!enrolling&&!deciding;}
el('kind').addEventListener('change',showFields);showFields();
el('delivery').onchange=()=>{el('relay-settings').hidden=el('delivery').value!=='relay';el('relay-ack').checked=false;};
el('relay-url').addEventListener('input',()=>{el('relay-ack').checked=false;});
async function jsonFile(file,max){if(!file||file.size>max)throw Error('Invalid file');return JSON.parse(await file.text());}
el('disclosure-request').addEventListener('change',async()=>{
 try{const request=await jsonFile(el('disclosure-request').files[0],10000),now=BigInt(Math.floor(Date.now()/1000));
  const checked=disclosureRequest(request,now);
  if(request.version!==1||request.chainId!==97)throw Error();
  el('recipient').value=checked.audience;el('purpose').value=checked.purpose;el('challenge').value=checked.challenge;
  el('status').textContent='Request loaded. Review the recipient and purpose before preparing the disclosure.';
 }catch{el('status').textContent='Could not load this request. Check the file and its expiry.';}
});
function details(rows){el('details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('details').append(dt,dd);}}
function prove(kind,params){return new Promise((resolve,reject)=>{
 const worker=new Worker('/prover.js',{type:'module'}),timer=setTimeout(()=>{worker.terminate();reject(Error('Proof timed out'));},120000);
 worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('Proof failed'));};
 worker.onmessage=({data})=>{clearTimeout(timer);worker.terminate();data.error?reject(Error('Proof failed')):resolve(data);};
 worker.postMessage({kind,params});
});}
el('recover-form').onsubmit=async event=>{
 event.preventDefault();if(busy)return;busy=true;clear();for(const control of el('recover-form').elements)control.disabled=true;
 try{
  const manifest=await jsonFile(el('manifest').files[0],250000),envelope=await jsonFile(el('note').files[0],140000);
  if(manifest.chainId!==97)throw Error('Manifest is for another chain');
  let choice=el('kind').value;const automatic=choice==='auto',recipient=['enroll','decision'].includes(choice)?null:getAddress(el('recipient').value.trim());
  el('status').textContent='Connecting wallet and checking public round data…';
  const wallet=await connectWallet(window.ethereum);
  const snapshot=await readRound(wallet.provider,abi,manifest.launcher,manifest);
  const note=await restoreNote(envelope,el('passphrase').value,snapshot.policy);el('passphrase').value='';
  if(automatic){
    choice=recoveryCandidate(snapshot,note).method;
    if(choice==='wait'){el('status').textContent='No claim or refund is available at this snapshot. Check again after the relevant deadline or round outcome.';return;}
    if(choice==='not-deposited'){el('status').textContent='This note was not found in the verified funding inventory. Check the recovery file and round.';return;}
  }
  if(choice==='unused' && snapshot.phase!==5 && snapshot.timestamp<snapshot.cutoff)throw Error('Unenrolled refunds are not available yet');
  let expiry=snapshot.timestamp+3600n;const kind=choice==='enroll'?'enroll':choice==='decision'?'decision':choice==='disclose'?'disclose':choice==='unused'?'reclaim':'redeem';
  let params;
  if(kind==='enroll'){
    if(snapshot.phase!==0||snapshot.timestamp<snapshot.enrollment||snapshot.timestamp>=snapshot.cutoff)throw Error('Enrollment is closed');
    const credentialList=await jsonFile(el('credentials').files[0],10000);
    if(!Array.isArray(credentialList)||credentialList.length<1||credentialList.length>16||!credentialList.every(x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,76})$/.test(x)))throw Error('Invalid credential snapshot');
    const credentialExpiry=el('credential-expiry').value;
    if(!/^[1-9][0-9]{0,19}$/.test(credentialExpiry))throw Error('Invalid credential expiry');
    params=enrollment(snapshot,note,Number(el('role').value),BigInt(credentialExpiry),credentialList.map(BigInt));
  }else if(kind==='disclose'){
    const purpose=el('purpose').value.trim(),challenge=el('challenge').value.trim();
    if(!purpose||!/^0x[0-9a-fA-F]{64}$/.test(challenge))throw Error('Invalid disclosure scope');
    if(el('disclosure-request').files[0]){
      const request=await jsonFile(el('disclosure-request').files[0],10000);
      disclosureRequest(request,snapshot.timestamp);
      if(BigInt(request.expiry)<expiry)expiry=BigInt(request.expiry);
      matchDisclosureRequest(request,{version:1,chainId:97,launcher:manifest.launcher,audience:recipient,purpose,challenge,expiry:String(expiry)},snapshot.timestamp);
    }
    const purposeField=BigInt(keccak256(toUtf8Bytes(purpose)))%F,challengeField=BigInt(challenge)%F;
    params=disclose(snapshot,note,{audience:BigInt(recipient),purpose:purposeField,challenge:challengeField,expiry},el('displaced').checked);
  }else if(kind==='decision'){
    if(snapshot.phase!==1&&snapshot.phase!==2)throw Error('Clearing is not active');
    params=decision(snapshot,note,Number(el('slot').value));
  }else params=kind==='reclaim'?reclaim(snapshot,note,recipient,expiry):redeem(snapshot,note,recipient,expiry,choice==='departed');
  if(kind==='redeem' && Boolean(params.branch)!==(choice==='allocation'))throw Error('This note does not match the chosen action');
  el('status').textContent='Generating and verifying the proof on this device…';
  const result=await prove(kind,params);
  if(kind==='disclose'){
    disclosure=disclosureReceipt(params,result,{launcher:manifest.launcher,audience:recipient,purpose:el('purpose').value.trim(),challenge:el('challenge').value.trim(),expiry});
    details([['Network','BNB Smart Chain Testnet (97)'],['Launcher',manifest.launcher],['Recipient',recipient],['Purpose',disclosure.purpose],['Expiry (UTC)',new Date(Number(expiry)*1000).toUTCString()]]);
    el('status').textContent='Non-spending proof verified locally. Copies cannot be revoked.';el('download-proof').hidden=false;return;
  }
  const tx=transactionForProof(kind,params,result,manifest.launcher);
  prepared={tx,wallet,manifest,snapshot,kind,params};
  const common=[['Network','BNB Smart Chain Testnet (97)'],['Launcher',tx.to],['Snapshot block',snapshot.height.toString()],['Connected wallet (visible to RPC)',wallet.address]];
  const action=kind==='enroll'?[['Action','Enroll funded note'],['Public role',['Liquidity','Builder','Supporter','Legacy holder'][params.role]],['Public slot',String(params.slot)],['Credential uniqueness marker',String(params.unique)]]:kind==='decision'?[['Action','Submit clearing decision'],['Public slot',String(params.slot)],['Public pass',String(params.pass)],['Public result',params.result?'Stay':'Leave']]:[['Action',({unused:'Refund unenrolled deposit',refund:'Refund seat',departed:'Refund replaced participant',allocation:'Claim allocation'})[choice]],['Recipient',recipient],['Asset',params.asset===0n?'tBNB':getAddress('0x'+params.asset.toString(16).padStart(40,'0'))],['Amount in base units',params.amount.toString()],['Relay fee','0'],['Proof expiry (UTC)',new Date(Number(expiry)*1000).toUTCString()]];
  const classBound=['enroll','unused','allocation','refund','departed'].includes(choice)?publicClassUpperBound(snapshot,choice,Number(params.bucket)):null;
  const visibility=classBound===null?[]:[['Public class size before other information','At most '+classBound+' public '+(classBound===1?'commitment':'commitments')+'; this is not an anonymity guarantee']];
  details([...common,...action,...visibility]);
  el('status').textContent=automatic?'Proof verified locally. This does not check whether the entitlement was already spent; review before submitting.':'Proof verified locally. Review the details before submitting.';el('send').disabled=false;
 }catch(error){el('status').textContent='Could not prepare this request. Check the files, passphrase, action, wallet network and deployment. No transaction was sent.';}
 finally{el('passphrase').value='';for(const control of el('recover-form').elements)control.disabled=false;busy=false;}
};
function relayControls(){
 el('relay-retry').hidden=!relayOperation||(relayOperation.tx&&relayOperation.state!=='unknown')||Date.now()/1000>=relayOperation.request.expires;
 el('relay-check').hidden=!relayOperation?.tx;
 el('relay-forget').hidden=!relayOperation;
}
async function dispatchRelay(){
 const op=relayOperation;
 try{
  const result=await submitRelay(op.origin,op.request);
  op.tx=result.tx;op.state=result.state;
  el('relay-status').textContent='Relay accepted the request. Transaction '+result.tx+'; this is not yet chain confirmation.';
 }catch{
  el('relay-status').textContent='The relay response was not confirmed. It may already have broadcast. Retry only this exact request or check the chain; do not assume it failed.';
 }finally{relayControls();}
}
el('send').onclick=async()=>{
 if(busy||!prepared)return;
 if(el('delivery').value==='relay'){
  try{if(relayOperation||!el('relay-ack').checked)throw Error();relayOrigin(el('relay-url').value.trim());}
  catch{el('status').textContent='Enter a relay HTTPS origin and acknowledge the privacy disclosure. Finish tracking or forget any prior relay request first.';return;}
 }
 busy=true;el('send').disabled=true;
 const item=prepared;prepared=undefined;
 try{
  const current=await readRound(item.wallet.provider,abi,item.manifest.launcher,item.manifest);
  if(current.policy!==item.snapshot.policy||current.phase!==item.snapshot.phase||current.outcome!==item.snapshot.outcome||current.roots[item.params.bucket]!==item.snapshot.roots[item.params.bucket]||(item.kind==='enroll'&&(current.issuerRoot!==item.snapshot.issuerRoot||current.seats.length!==item.snapshot.seats.length))||(item.kind==='decision'&&(current.frozen!==item.snapshot.frozen||current.mask!==item.snapshot.mask||current.pass!==item.snapshot.pass||current.answered!==item.snapshot.answered)))throw Error('Round changed');
  if(el('delivery').value==='relay'){
   if(relayOperation||!el('relay-ack').checked)throw Error('Relay acknowledgement required');
   const origin=relayOrigin(el('relay-url').value.trim()),expires=Math.floor(Date.now()/1000)+120;
   const request=await prepareRelayRequest(item.tx,expires);
   relayOperation={origin,request,id:request.id,provider:item.wallet.provider,expected:item.tx,tx:null};relayControls();
   el('status').textContent='Sending the proof transaction to the selected relay. Your note and witnesses are not included.';
   await dispatchRelay();
  }else{
   await submitDirect(item.wallet,item.tx,{onUpdate:update=>{
    const labels={awaiting_signature:'Review the transaction in your wallet.',pending:'Pending. Waiting for confirmations.',confirmed:'Confirmed at the requested depth. Reorganizations remain possible.',orphaned:'The confirming block changed. Check the chain before retrying.',reverted:'The transaction reverted.'};
    el('status').textContent=labels[update.state]??'Checking transaction…';
    if(update.hash)details([['Transaction hash',update.hash],['Launcher',item.tx.to],...(['enroll','decision'].includes(item.kind)?[['Public slot',String(item.params.slot)]]:[['Recipient',getAddress('0x'+item.params.recipient.toString(16).padStart(40,'0'))]])]);
   }});
  }
 }catch{el('status').textContent='The request was not confirmed. Check your wallet and transaction history before retrying.';}
 finally{busy=false;}
};
el('relay-retry').onclick=async()=>{if(!relayOperation||busy)return;busy=true;try{await dispatchRelay();}finally{busy=false;}};
el('relay-check').onclick=async()=>{if(!relayOperation?.tx||busy)return;busy=true;const op=relayOperation;try{
 let reported='unavailable';try{reported=await relayStatus(op.origin,op);op.state=reported;relayControls();}catch{}
 const observed=await observeRelayTransaction(op.provider,op.tx,op.expected);
 const labels={pending:'No depth-confirmed receipt yet.',orphaned:'The receipt block is no longer canonical.',confirmed:'Confirmed at 12 blocks by the selected RPC; a reorganization remains possible.',reverted:'The transaction reverted at the selected confirmation depth.'};
 el('relay-status').textContent=labels[observed.state]+' Relay report: '+reported+'. Transaction '+op.tx+'.';
 }catch{el('relay-status').textContent='Could not verify the receipt with the selected RPC. Do not assume confirmation. Transaction '+op.tx+'.';}finally{busy=false;}};
el('relay-forget').onclick=()=>{if(!relayOperation||busy)return;relayOperation=undefined;el('relay-status').textContent='Tracking removed. The transaction may still be pending or confirmed; inspect the chain before retrying.';relayControls();};

el('download-proof').onclick=()=>{if(!disclosure)return;const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(disclosure)],{type:'application/json'}));link.download='convene-disclosure.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000);};
