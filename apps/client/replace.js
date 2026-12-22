import * as age from 'age-encryption';
import {BrowserProvider,getAddress,getBytes,hexlify} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {encryptBackup,decryptBackup} from '../../packages/sdk/src/note-backup.js';
import {restoreNote,backupNote,F} from '../../packages/sdk/src/notes.js';
import {sealTerms,openTerms} from '../../packages/sdk/src/transfer.js';
import {enrollment,consent} from '../../packages/sdk/src/protocol.js';
import {connectWallet,submitDirect,transactionForReplacement} from '../../packages/sdk/src/transactions.js';
import {relayOrigin,prepareRelayRequest,submitRelay,relayStatus,observeRelayTransaction} from '../../packages/sdk/src/relay-client.js';
import fields from '../../circuits/protocol/public-inputs.json' with {type:'json'};
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id),encoder=new TextEncoder(),decoder=new TextDecoder();
let identity,terms,offer,offerSaved=false,prepared,busy=false,consentRelay;
const file=async(input,max)=>{const f=el(input).files[0];if(!f||f.size>max)throw Error();return f;};
const json=async(input,max)=>JSON.parse(await (await file(input,max)).text());
function save(name,data,type='application/json'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);}
function details(rows){el('consent-details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('consent-details').append(dt,dd);}}
async function provider(){if(!window.ethereum||await window.ethereum.request({method:'eth_chainId'})!=='0x61')throw Error();return new BrowserProvider(window.ethereum,'any');}
async function snapshot(manifest,p){if(manifest.chainId!==97)throw Error();const s=await readRound(p,abi,manifest.launcher,manifest);if(s.phase!==0||s.timestamp<s.enrollment||s.timestamp>=s.cutoff)throw Error();return s;}
function work(message){return new Promise((resolve,reject)=>{const w=new Worker('/prover.js',{type:'module'}),timer=setTimeout(()=>{w.terminate();reject(Error());},120000);w.onerror=()=>{clearTimeout(timer);w.terminate();reject(Error());};w.onmessage=({data})=>{clearTimeout(timer);w.terminate();data.error?reject(Error()):resolve(data);};w.postMessage(message);});}
function setForm(form,disabled){for(const control of el(form).elements)control.disabled=disabled;}
el('identity-form').onsubmit=async event=>{event.preventDefault();try{const key=await age.generateIdentity(),recipient=await age.identityToRecipient(key);const bytes=encoder.encode(key);try{identity=await encryptBackup(bytes,el('identity-password').value);}finally{bytes.fill(0);}el('identity-status').textContent='Public recipient: '+recipient+'. Confirm it with the current owner through a trusted channel.';el('identity-download').disabled=false;}catch{el('identity-status').textContent='Could not create the encrypted identity. Use a strong passphrase.';}finally{el('identity-password').value='';}};
el('identity-password').addEventListener('input',()=>{identity=undefined;el('identity-download').disabled=true;});
el('identity-download').onclick=()=>{if(identity)save('convene-transfer-identity.json',JSON.stringify(identity));};
for(const id of ['terms-manifest','terms-note','terms-password','terms-slot','terms-recipient','terms-consent'])el(id).addEventListener('input',()=>{terms=undefined;el('terms-download').disabled=true;});
el('terms-form').onsubmit=async event=>{event.preventDefault();setForm('terms-form',true);terms=undefined;el('terms-download').disabled=true;try{const manifest=await json('terms-manifest',250000),noteFile=await json('terms-note',140000),p=await provider(),s=await snapshot(manifest,p),note=await restoreNote(noteFile,el('terms-password').value,s.policy);terms=await sealTerms(s,note,Number(el('terms-slot').value),el('terms-recipient').value.trim(),el('terms-consent').checked);el('terms-status').textContent='Terms encrypted for the specified recipient. Authenticate the recipient before sharing the file.';el('terms-download').disabled=false;}catch{el('terms-status').textContent='Could not encrypt the terms. Check the round, slot, note, recipient and network.';}finally{el('terms-password').value='';setForm('terms-form',false);}};
el('terms-download').onclick=()=>{if(terms)save('convene-encrypted-terms.age',terms,'application/octet-stream');};
for(const id of ['offer-manifest','offer-note','offer-password','offer-identity','offer-identity-password','offer-terms','offer-credentials','offer-slot','offer-expiry'])el(id).addEventListener('input',()=>{offer=undefined;offerSaved=false;el('offer-note-download').disabled=true;el('offer-saved').disabled=true;el('offer-saved').checked=false;el('offer-download').disabled=true;});
el('offer-form').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;setForm('offer-form',true);offer=undefined;offerSaved=false;el('offer-download').disabled=true;el('offer-note-download').disabled=true;el('offer-saved').disabled=true;try{
 const manifest=await json('offer-manifest',250000),backup=await json('offer-note',140000),identityFile=await json('offer-identity',140000),encrypted=new Uint8Array(await (await file('offer-terms',4096)).arrayBuffer()),credentials=await json('offer-credentials',10000),slot=Number(el('offer-slot').value),expiry=el('offer-expiry').value;
 if(!Array.isArray(credentials)||credentials.length<1||credentials.length>16||!credentials.every(x=>typeof x==='string'&&/^(0|[1-9][0-9]{0,76})$/.test(x))||!/^[1-9][0-9]{0,19}$/.test(expiry))throw Error();
 const p=await provider(),s=await snapshot(manifest,p),note=await restoreNote(backup,el('offer-password').value,s.policy),identityBytes=await decryptBackup(identityFile,el('offer-identity-password').value);
 let updated;try{updated=await openTerms(s,note,slot,decoder.decode(identityBytes),encrypted);}finally{identityBytes.fill(0);}
 const updatedBackup=await backupNote(updated,el('offer-password').value),params=enrollment(s,updated,s.seats[slot].role,BigInt(expiry),credentials.map(BigInt),slot);
 el('offer-status').textContent='Generating and verifying successor eligibility locally…';
 const proof=await work({kind:'enroll',params});
 offer={backup:updatedBackup,public:{version:1,chainId:97,launcher:getAddress(manifest.launcher),publicInputs:proof.publicInputs,proof:hexlify(proof.proof)}};
 el('offer-status').textContent='Terms matched and proof verified. Store the updated note before sharing the offer.';el('offer-note-download').disabled=false;
 }catch{el('offer-status').textContent='Could not prepare the offer. Check files, eligibility, terms, slot and network. No transaction was sent.';}finally{el('offer-password').value='';el('offer-identity-password').value='';setForm('offer-form',false);busy=false;}};
el('offer-note-download').onclick=()=>{if(!offer)return;save('convene-successor-note.json',JSON.stringify(offer.backup));offerSaved=true;el('offer-saved').disabled=false;};
el('offer-saved').onchange=()=>{el('offer-download').disabled=!(offer&&offerSaved&&el('offer-saved').checked);};
el('offer-download').onclick=()=>{if(offer&&offerSaved&&el('offer-saved').checked)save('convene-public-offer.json',JSON.stringify(offer.public));};
for(const id of ['consent-manifest','consent-note','consent-password','consent-offer'])el(id).addEventListener('input',()=>{prepared=undefined;el('consent-send').disabled=true;details([]);});
el('consent-form').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;setForm('consent-form',true);prepared=undefined;el('consent-send').disabled=true;try{
 const manifest=await json('consent-manifest',250000),backup=await json('consent-note',140000),publicOffer=await json('consent-offer',30000);
 if(!publicOffer||Object.keys(publicOffer).sort().join()!=='chainId,launcher,proof,publicInputs,version'||publicOffer.version!==1||publicOffer.chainId!==97||getAddress(publicOffer.launcher)!==getAddress(manifest.launcher)||!/^0x[0-9a-fA-F]+$/.test(publicOffer.proof)||getBytes(publicOffer.proof).length!==7616||!Array.isArray(publicOffer.publicInputs)||publicOffer.publicInputs.length!==13)throw Error();
 const w=await connectWallet(window.ethereum),s=await snapshot(manifest,w.provider),values=publicOffer.publicInputs.map(BigInt);
 if(values.some(x=>x<0n||x>=F))throw Error();
 const successor=Object.fromEntries(fields.enroll.map((key,i)=>[key,values[i]]));for(const key of ['bucket','role','slot','revision'])successor[key]=Number(successor[key]);
 if(successor.policy!==s.policy||successor.tree!==s.roots[successor.bucket]||successor.issuer_root!==s.issuerRoot||successor.cutoff!==s.cutoff)throw Error();
 const successorProof={proof:getBytes(publicOffer.proof),publicInputs:publicOffer.publicInputs};await work({kind:'enroll',record:successorProof});
 const note=await restoreNote(backup,el('consent-password').value,s.policy),expiry=s.timestamp+600n<s.cutoff?s.timestamp+600n:s.cutoff,authorization=consent(s,note,successor.slot,successor,expiry),authorizationProof=await work({kind:'consent',params:authorization});
 const tx=transactionForReplacement(successor,successorProof,authorization,authorizationProof,manifest.launcher);prepared={manifest,wallet:w,snapshot:s,successor,authorization,tx};
 details([['Network','BNB Smart Chain Testnet (97)'],['Launcher',tx.to],['Public slot',String(successor.slot)],['Current version',String(authorization.revision)],['Role',['Liquidity','Builder','Supporter','Legacy holder'][successor.role]],['Funding asset',successor.bucket?getAddress(s.legacy):'tBNB'],['Refund amount in base units',String(successor.bucket?s.legacyUnit:s.unit)],['Refund commitment',String(authorization.refund)],['Authorization expiry (UTC)',new Date(Number(expiry)*1000).toUTCString()],['Connected wallet (visible to RPC)',w.address]]);
 el('consent-status').textContent='Both proofs verified locally. Review the exact transition before authorizing.';el('consent-send').disabled=false;
 }catch{el('consent-status').textContent='Could not prepare consent. Check the offer, note, current round and wallet. No transaction was sent.';}finally{el('consent-password').value='';setForm('consent-form',false);busy=false;}};
el('consent-delivery').onchange=()=>{el('consent-relay-settings').hidden=el('consent-delivery').value!=='relay';el('consent-relay-ack').checked=false;};
el('consent-relay-url').addEventListener('input',()=>{el('consent-relay-ack').checked=false;});
function relayControls(){
 el('consent-relay-retry').hidden=!consentRelay||(consentRelay.tx&&consentRelay.state!=='unknown')||Date.now()/1000>=consentRelay.request.expires;
 el('consent-relay-check').hidden=!consentRelay?.tx;el('consent-relay-forget').hidden=!consentRelay;
}
async function dispatchRelay(){const op=consentRelay;try{
 const result=await submitRelay(op.origin,op.request);op.tx=result.tx;op.state=result.state;
 el('consent-relay-status').textContent='Relay accepted the request. Transaction '+result.tx+'; this is not yet chain confirmation.';
 }catch{el('consent-relay-status').textContent='The relay response was not confirmed. It may already have broadcast. Retry only this exact request or check the chain.';}finally{relayControls();}}
el('consent-send').onclick=async()=>{if(!prepared||busy)return;
 if(el('consent-delivery').value==='relay'){
  try{if(consentRelay||!el('consent-relay-ack').checked)throw Error();relayOrigin(el('consent-relay-url').value.trim());}
  catch{el('consent-status').textContent='Enter a relay HTTPS origin and acknowledge the privacy disclosure. Finish tracking or forget any prior relay request first.';return;}
 }
 busy=true;el('consent-send').disabled=true;const item=prepared;prepared=undefined;try{
 const s=await snapshot(item.manifest,item.wallet.provider),old=item.snapshot.seats[item.successor.slot],now=s.seats[item.successor.slot];
 if(s.policy!==item.snapshot.policy||s.issuerRoot!==item.snapshot.issuerRoot||s.roots[item.successor.bucket]!==item.snapshot.roots[item.successor.bucket]||!now||now.revision!==old.revision||now.owner!==old.owner||now.output!==old.output||now.condition!==old.condition)throw Error();
 if(el('consent-delivery').value==='relay'){
  if(consentRelay||!el('consent-relay-ack').checked)throw Error();
  const origin=relayOrigin(el('consent-relay-url').value.trim()),request=await prepareRelayRequest(item.tx,Math.floor(Date.now()/1000)+120);
  consentRelay={origin,request,id:request.id,provider:item.wallet.provider,expected:item.tx,tx:null};relayControls();
  el('consent-status').textContent='Sending the proof transaction to the selected relay. The encrypted terms and note are not included.';await dispatchRelay();
 }else await submitDirect(item.wallet,item.tx,{onUpdate:update=>{const labels={awaiting_signature:'Review replacement in your wallet.',pending:'Pending. Waiting for confirmations.',confirmed:'Confirmed at the requested depth. Reorganizations remain possible.',orphaned:'The confirming block changed. Check the chain.',reverted:'The transaction reverted.'};el('consent-status').textContent=labels[update.state]??'Checking transaction…';if(update.hash)details([['Transaction hash',update.hash],['Launcher',item.tx.to],['Public slot',String(item.successor.slot)]]);}});
 }catch{el('consent-status').textContent='Replacement was not confirmed. Check the round and wallet history before retrying.';}finally{busy=false;}};
el('consent-relay-retry').onclick=async()=>{if(!consentRelay||busy)return;busy=true;try{await dispatchRelay();}finally{busy=false;}};
el('consent-relay-check').onclick=async()=>{if(!consentRelay?.tx||busy)return;busy=true;const op=consentRelay;try{
 let reported='unavailable';try{reported=await relayStatus(op.origin,op);op.state=reported;relayControls();}catch{}
 const observed=await observeRelayTransaction(op.provider,op.tx,op.expected);
 const labels={pending:'No depth-confirmed receipt yet.',orphaned:'The receipt block is no longer canonical.',confirmed:'Confirmed at 12 blocks by the selected RPC; a reorganization remains possible.',reverted:'The transaction reverted at the selected confirmation depth.'};
 el('consent-relay-status').textContent=labels[observed.state]+' Relay report: '+reported+'. Transaction '+op.tx+'.';
 }catch{el('consent-relay-status').textContent='Could not verify the receipt with the selected RPC. Do not assume confirmation. Transaction '+op.tx+'.';}finally{busy=false;}};
el('consent-relay-forget').onclick=()=>{if(!consentRelay||busy)return;consentRelay=undefined;el('consent-relay-status').textContent='Tracking removed. The transaction may still be pending or confirmed; inspect the chain before retrying.';relayControls();};
