import {getAddress,hexlify,keccak256,toUtf8Bytes} from 'ethers';
import fields from '../../../circuits/protocol/public-inputs.json' with {type:'json'};
import {F} from './notes.js';
const proofLength=7232;
function scopeValues(audience,purpose,challenge){
  if(typeof purpose!=='string'||purpose.trim()!==purpose||purpose.length<1||purpose.length>160||!/^0x[0-9a-fA-F]{64}$/.test(challenge))throw Error('Invalid disclosure scope');
  const address=getAddress(audience),p=BigInt(keccak256(toUtf8Bytes(purpose)))%F,c=BigInt(challenge)%F;
  if(BigInt(address)===0n||p===0n||c===0n)throw Error('Invalid disclosure scope');
  return {address,p,c};
}
export function disclosureReceipt(params,result,{launcher,audience,purpose,challenge,expiry}){
  const scope=scopeValues(audience,purpose,challenge);
  const expected=fields.disclose.map(k=>BigInt(params[k]));
  if(!result||!(result.proof instanceof Uint8Array)||result.proof.length!==proofLength||!Array.isArray(result.publicInputs)||result.publicInputs.length!==expected.length||result.publicInputs.some((x,i)=>BigInt(x)!==expected[i]))throw Error('Proof statement mismatch');
  if(BigInt(params.audience)!==BigInt(scope.address)||BigInt(params.purpose)!==scope.p||BigInt(params.challenge)!==scope.c||BigInt(params.expiry)!==BigInt(expiry))throw Error('Disclosure scope mismatch');
  // Explicit allow-list. Never serialize params, note, path, keys or witness.
  return {version:1,chainId:97,launcher:getAddress(launcher),audience:scope.address,purpose,challenge,expiry:String(expiry),publicInputs:result.publicInputs,proof:hexlify(result.proof)};
}
export function inspectDisclosure(receipt,manifest,now){
  const keys=['audience','chainId','challenge','expiry','launcher','proof','publicInputs','purpose','version'];
  if(!receipt||Object.keys(receipt).sort().join()!==keys.join()||receipt.version!==1||receipt.chainId!==97||manifest.chainId!==97||getAddress(receipt.launcher)!==getAddress(manifest.launcher))throw Error('Invalid disclosure');
  const scope=scopeValues(receipt.audience,receipt.purpose,receipt.challenge);
  if(!/^0x[0-9a-fA-F]+$/.test(receipt.proof)||receipt.proof.length!==2+proofLength*2||!Array.isArray(receipt.publicInputs)||receipt.publicInputs.length!==fields.disclose.length)throw Error('Invalid disclosure proof');
  const words=receipt.publicInputs.map(BigInt);
  if(words.some(x=>x<0n||x>=F)||words[0]!==BigInt(manifest.policy)||words[4]!==BigInt(scope.address)||words[5]!==scope.p||words[6]!==scope.c||words[7]!==BigInt(receipt.expiry)||words[7]<=BigInt(now))throw Error('Disclosure scope or expiry mismatch');
  return {root:words[1],branch:words[2],bucket:words[3],audience:scope.address,expiry:words[7]};
}

// The relying party creates this public request locally. It contains no note
// secrets, but its audience and purpose are still potentially sensitive.
export function disclosureRequest({launcher,audience,purpose,challenge,expiry},now){
  const scope=scopeValues(audience,purpose,challenge),end=BigInt(expiry),start=BigInt(now);
  if(BigInt(launcher)===0n||BigInt(challenge)>=F||end<=start||end>start+2592000n)throw Error('Invalid disclosure request');
  return {version:1,chainId:97,launcher:getAddress(launcher),audience:scope.address,purpose,challenge:challenge.toLowerCase(),expiry:String(end)};
}
export function matchDisclosureRequest(request,receipt,now){
  const keys=['audience','chainId','challenge','expiry','launcher','purpose','version'];
  if(!request||Object.keys(request).sort().join()!==keys.join()||request.version!==1||request.chainId!==97)throw Error('Invalid disclosure request');
  const normalized=disclosureRequest(request,BigInt(request.expiry)-1n);
  if(Object.keys(normalized).some(key=>normalized[key]!==request[key])||BigInt(now)>=BigInt(request.expiry)||
    receipt.version!==1||receipt.chainId!==97||getAddress(receipt.launcher)!==request.launcher||getAddress(receipt.audience)!==request.audience||
    receipt.purpose!==request.purpose||receipt.challenge.toLowerCase()!==request.challenge||BigInt(receipt.expiry)>BigInt(request.expiry)||BigInt(receipt.expiry)<=BigInt(now))throw Error('Disclosure does not match request');
  return true;
}
