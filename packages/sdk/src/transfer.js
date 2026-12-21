// Exchange the one-time recipient over an authenticated channel. The onchain
// terms commitment authenticates the opening. This file confers no consent.
import {Encrypter,Decrypter} from 'age-encryption';
import {condition,rights} from './notes.js';

export async function sealTerms(snapshot,note,slot,recipient,acknowledgeDisclosure){
  const current=snapshot.seats[slot];
  if(acknowledgeDisclosure!==true || snapshot.policy!==note.policy || current.owner!==rights(note).owner ||
    current.condition!==condition(note,slot)) throw Error('Cannot share terms');
  const envelope={version:1,policy:String(note.policy),slot,revision:current.revision,thresholds:note.thresholds,minimum:String(note.minimum),salt:String(note.salt)};
  const encryptor=new Encrypter();
  encryptor.addRecipient(recipient);
  return encryptor.encrypt(JSON.stringify(envelope));
}
export async function openTerms(snapshot,successor,slot,identity,ciphertext){
  try{
    if(!(ciphertext instanceof Uint8Array) || ciphertext.length>4096)throw Error();
    const decryptor=new Decrypter();
    decryptor.addIdentity(identity);
    const data=JSON.parse(await decryptor.decrypt(ciphertext,'text'));
    const current=snapshot.seats[slot];
    if(data.version!==1 || data.policy!==String(snapshot.policy) || data.slot!==slot || data.revision!==current.revision ||
       current.bucket!==successor.bucket || snapshot.policy!==successor.policy || current.owner===rights(successor).owner)throw Error();
    const result={...successor,minimum:BigInt(data.minimum),salt:BigInt(data.salt),thresholds:data.thresholds};
    if(condition(result,slot)!==current.condition)throw Error();
    return result;
  }catch{throw Error('Invalid, stale or unauthenticated terms');}
}
