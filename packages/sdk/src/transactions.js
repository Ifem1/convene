import {BrowserProvider,Interface,getAddress} from 'ethers';
import abi from '../../../contracts/Convene.abi.json' with {type:'json'};
import fields from '../../../circuits/protocol/public-inputs.json' with {type:'json'};
import {F} from './notes.js';
const iface=new Interface(abi);
const methods={enroll:'enroll',decision:'submitDecision',redeem:'redeem',reclaim:'reclaim'};
const scalar=x=>typeof x==='boolean'?BigInt(Number(x)):BigInt(x);

// The proof worker must authenticate the result against its pinned key first.
// Construct calldata solely from that result after checking every public word.
function evidenceFor(kind,parameters,result){
  if(!Object.hasOwn(fields,kind)||!result||!(result.proof instanceof Uint8Array)||!Array.isArray(result.publicInputs))throw Error('Invalid proof result');
  const expected=fields[kind].flatMap(k=>parameters[k]).map(scalar);
  const provided=result.publicInputs.map(scalar);
  if(expected.length!==provided.length||provided.some((x,i)=>x<0n||x>=F||x!==expected[i]))throw Error('Proof statement mismatch');
  const length=kind==='enroll'?7616:7232;
  if(result.proof.length!==length)throw Error('Unexpected proof size');
  return {inputs:provided,proof:'0x'+Array.from(result.proof,b=>b.toString(16).padStart(2,'0')).join('')};
}
export function transactionForProof(kind,parameters,result,launcher){
  if(!Object.hasOwn(methods,kind))throw Error('Invalid proof result');
  const evidence=evidenceFor(kind,parameters,result);
  return {chainId:97,to:getAddress(launcher),data:iface.encodeFunctionData(methods[kind],[evidence]),value:0n};
}

// Both proofs must be locally verified before use. Check that they authorize
// the same replacement, including the funding marker and current version.
export function transactionForReplacement(successor,successorProof,authorization,authorizationProof,launcher){
  const successorEvidence=evidenceFor('enroll',successor,successorProof);
  const consentEvidence=evidenceFor('consent',authorization,authorizationProof);
  for(const [a,b] of [['policy','policy'],['slot','slot'],['condition','condition'],['role','role'],['bucket','bucket'],['owner_commit','new_owner'],['output','new_output'],['marker','marker']]){
    if(scalar(successor[a])!==scalar(authorization[b]))throw Error('Replacement statement mismatch');
  }
  if(scalar(successor.revision)!==scalar(authorization.revision)+1n)throw Error('Replacement version mismatch');
  return {chainId:97,to:getAddress(launcher),data:iface.encodeFunctionData('substitute',[successorEvidence,consentEvidence]),value:0n};
}

// Explicitly requests access only after the caller initiates a wallet action.
// Direct submissions expose the sender. The caller supplies current snapshots,
// presents the public transaction details and never sends witnesses to a relay.
export async function connectWallet(injected){
  if(!injected||typeof injected.request!=='function')throw Error('Wallet unavailable');
  if(await injected.request({method:'eth_chainId'})!=='0x61')throw Error('Switch your wallet to BSC Testnet');
  const accounts=await injected.request({method:'eth_requestAccounts'});
  if(!Array.isArray(accounts)||accounts.length===0)throw Error('Wallet access was not granted');
  const provider=new BrowserProvider(injected,'any');
  return {provider,address:getAddress(accounts[0])};
}

export async function submitDirect(wallet,transaction,{confirmations=2,onUpdate=()=>{}}={}){
  if(transaction.chainId!==97||!Number.isSafeInteger(confirmations)||confirmations<1)throw Error('Invalid transaction');
  if(await wallet.provider.send('eth_chainId',[])!=='0x61')throw Error('Switch your wallet to BSC Testnet');
  const signer=await wallet.provider.getSigner(wallet.address);
  const from=await signer.getAddress();
  if(getAddress(from)!==wallet.address)throw Error('Wallet account changed');
  const to=getAddress(transaction.to);
  const request={chainId:97,to,data:transaction.data,value:transaction.value};
  await wallet.provider.call({...request,from});
  const estimate=await wallet.provider.estimateGas({...request,from});
  if(await wallet.provider.send('eth_chainId',[])!=='0x61')throw Error('Wallet network changed');
  onUpdate({state:'awaiting_signature',gasEstimate:estimate});
  const sent=await signer.sendTransaction(request);
  onUpdate({state:'pending',hash:sent.hash});
  const receipt=await sent.wait(confirmations);
  if(!receipt||receipt.status!==1){onUpdate({state:'reverted',hash:sent.hash});throw Error('Transaction reverted');}
  const block=await wallet.provider.send('eth_getBlockByNumber',['0x'+receipt.blockNumber.toString(16),false]);
  if(!block||block.hash!==receipt.blockHash||await wallet.provider.send('eth_chainId',[])!=='0x61'){
    onUpdate({state:'orphaned',hash:sent.hash});throw Error('Transaction confirmation changed');
  }
  onUpdate({state:'confirmed',hash:sent.hash,blockNumber:receipt.blockNumber,blockHash:receipt.blockHash,confirmations});
  return receipt;
}
