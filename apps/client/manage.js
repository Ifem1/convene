import {Contract,Interface,getAddress} from 'ethers';
import {readRound} from '../../packages/sdk/src/snapshot.js';
import {connectWallet,submitDirect} from '../../packages/sdk/src/transactions.js';
import abi from '../../contracts/Convene.abi.json' with {type:'json'};
const el=id=>document.getElementById(id),iface=new Interface(abi),phases=['Open','Frozen','Clearing','Cleared','Launched','Cancelled'];let item,busy=false;
function details(rows){el('details').replaceChildren();for(const [name,value] of rows){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=name;dd.textContent=value;el('details').append(dt,dd);}}
function clear(){item=undefined;el('action').disabled=true;el('send').disabled=true;details([]);}
el('manifest').addEventListener('input',clear);
function choose(){if(!item)return;const s=item.snapshot,valid={freeze:s.phase===0&&!s.paused&&s.timestamp>=s.cutoff&&s.timestamp<item.deadline,cancelExpired:s.phase<4&&(s.paused||s.timestamp>=item.deadline),executeLaunch:s.phase===3&&!s.paused&&s.timestamp<item.deadline};el('send').disabled=!valid[el('action').value];}
el('action').onchange=choose;
async function view(wallet,manifest){
 const s=await readRound(wallet.provider,abi,manifest.launcher,manifest),contract=new Contract(manifest.launcher,abi,wallet.provider);
 const deadline=await contract.deadline({blockTag:s.height});let counts=[0,0,0,0],quote=0n;
 for(const [i,seat] of s.seats.entries())if(s.mask&(1<<i)){counts[seat.role]++;if(seat.bucket===0)quote+=s.unit;}
 return {s,deadline,counts,quote};
}
el('inspect').onsubmit=async event=>{event.preventDefault();if(busy)return;busy=true;clear();el('inspect').querySelector('button').disabled=true;try{
 const file=el('manifest').files[0];if(!file||file.size>250000)throw Error();const manifest=JSON.parse(await file.text());if(manifest.chainId!==97)throw Error();
 const wallet=await connectWallet(window.ethereum),v=await view(wallet,manifest);item={manifest,wallet,snapshot:v.s,deadline:v.deadline};
 details([['Round',v.s.name+' ('+v.s.symbol+')'],['Launcher',getAddress(manifest.launcher)],['Public phase',phases[v.s.phase]],['Emergency pause',v.s.paused?'Active':'Inactive'],['Funded seats',String(v.s.seats.length)],['Active counts after freeze',v.counts.join(', ')],['Active native quote (wei)',String(v.quote)],['Current pass',String(v.s.pass)],['Decisions received mask',String(v.s.answered)],['Deadline (UTC)',new Date(Number(v.deadline)*1000).toUTCString()],['Outcome root',String(v.s.outcome)],['Token',v.s.token],['Pool',v.s.pool],['Initial allocation reserve (base units)',String(v.s.reserve)],['Remaining reserve (base units)',String(v.s.remaining)],['Locked legacy units',String(v.s.legacyLocked)],['Snapshot block',String(v.s.height)],['Wallet sender',wallet.address]]);
 el('status').textContent='Public snapshot verified against the supplied manifest. Select an action and review it in your wallet.';el('action').disabled=false;choose();
 }catch{el('status').textContent='Could not inspect this round. Check the manifest, wallet network and RPC.';}finally{busy=false;el('inspect').querySelector('button').disabled=false;}};
el('send').onclick=async()=>{if(!item||busy)return;busy=true;el('send').disabled=true;const previous=item;item=undefined;try{
 const current=await view(previous.wallet,previous.manifest),s=current.s,old=previous.snapshot,action=el('action').value;
 if(s.policy!==old.policy||s.phase!==old.phase||s.frozen!==old.frozen||s.mask!==old.mask||s.pass!==old.pass||s.answered!==old.answered||s.paused!==old.paused)throw Error();
 const args=action==='executeLaunch'?[s.policy,s.frozen,BigInt(s.mask)]:[];
 const tx={chainId:97,to:getAddress(previous.manifest.launcher),data:iface.encodeFunctionData(action,args),value:0n};
 await submitDirect(previous.wallet,tx,{onUpdate:update=>{const labels={awaiting_signature:'Review the action in your wallet.',pending:'Pending. Waiting for confirmations.',confirmed:'Confirmed at the requested depth. Refresh and verify the resulting state.',orphaned:'The confirming block changed. Check the chain.',reverted:'The transaction reverted.'};el('status').textContent=labels[update.state]??'Checking transaction…';if(update.hash)details([['Transaction hash',update.hash],['Launcher',tx.to]]);}});
 }catch{el('status').textContent='The action was not confirmed. Refresh the round and check wallet history before retrying.';}finally{busy=false;el('action').disabled=true;}};
