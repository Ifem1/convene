import * as age from 'age-encryption';
import {Wallet} from 'ethers';
import {funding,rights} from '../../packages/sdk/src/notes.js';

// The owner bundle contains spend-capable material. It must be encrypted to an
// authenticated owner-controlled recipient and transferred over a restricted
// channel; creating ciphertext is not proof that the owner can restore it.
export async function encryptOwnerBundle(walletVault,noteFiles,recipient){
 if(!walletVault||walletVault.chainId!==97||!Array.isArray(walletVault.wallets)||walletVault.wallets.length===0||
    !Array.isArray(noteFiles)||noteFiles.length>1000||typeof recipient!=='string'||!/^age1[a-z0-9]+$/.test(recipient))throw Error('Invalid handover');
 const roles=new Set(),addresses=new Set();
 for(const wallet of walletVault.wallets){
  try{
   if(!wallet||typeof wallet.role!=='string'||!wallet.role||roles.has(wallet.role)||new Wallet(wallet.privateKey).address!==wallet.address||addresses.has(wallet.address))throw Error();
   roles.add(wallet.role);addresses.add(wallet.address);
  }catch{throw Error('Invalid handover wallet');}
 }
 const names=new Set(),leaves=new Set();
 for(const entry of noteFiles){
  if(!entry||!/^([a-z0-9-]*note[a-z0-9-]*)\.age$/.test(entry.name)||names.has(entry.name)||!entry.note||typeof entry.note!=='object')throw Error('Invalid handover note');
  names.add(entry.name);
  const note={...entry.note};
  for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum']){
   if(typeof note[key]!=='string'||!/^(0|[1-9][0-9]{0,76})$/.test(note[key]))throw Error('Invalid note encoding');
   note[key]=BigInt(note[key]);
  }
  const leaf=String(funding(note).leaf);rights(note);
  if(leaves.has(leaf))throw Error('Duplicate handover note');leaves.add(leaf);
 }
 const e=new age.Encrypter();e.addRecipient(recipient);
 return e.encrypt(JSON.stringify({version:1,chainId:97,wallets:walletVault.wallets,notes:noteFiles}));
}
