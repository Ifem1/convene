// Disposable chain-97 synthetic roles only. Never prints keys or an identity.
// Restricted temporary custody is separate from a durable owner handover.
import * as age from 'age-encryption';
import {Wallet} from 'ethers';
import {mkdir,open,readFile,lstat,readdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {encryptOwnerBundle} from '../ops/lib/owner-handover.js';
process.umask(0o077);
const dir=join(homedir(),'.local','state','convene-97');
const roles=['deployer','creator','trustee','issuer','relay',...Array.from({length:10},(_,i)=>'synthetic-'+i),...Array.from({length:10},(_,i)=>'recipient-'+i)];
async function save(name,data){
  const file=await open(join(dir,name),'wx',0o600);
  try{await file.writeFile(data);await file.sync();}finally{await file.close();}
  const directory=await open(dir,'r');try{await directory.sync();}finally{await directory.close();}
}
async function encrypt(data,recipient){
  const out=new age.Encrypter();
  out.addRecipient(recipient);
  return out.encrypt(data);
}
async function main(){
  if(process.argv[2]==='init'){
    await mkdir(dir,{mode:0o700});
    const id=await age.generateIdentity();
    const wallets=roles.map(role=>{
      const wallet=Wallet.createRandom();
      return {role,address:wallet.address,privateKey:wallet.privateKey};
    });
    const payload=JSON.stringify({chainId:97,wallets});
    await save('local.identity',id);
    await save('roles.age',await encrypt(payload,await age.identityToRecipient(id)));
    await save('addresses.json',JSON.stringify(wallets.map(({role,address})=>({role,address})),null,2));
  }
  const status=await lstat(dir);
  if(!status.isDirectory()||status.uid!==process.getuid()||(status.mode&0o077))throw Error();
  const dec=new age.Decrypter();
  dec.addIdentity(await readFile(join(dir,'local.identity'),'utf8'));
  const body=await dec.decrypt(await readFile(join(dir,'roles.age')),'text');
  const {chainId,wallets}=JSON.parse(body);
  if(chainId!==97 || roles.length!==wallets.length || new Set(wallets.map(x=>x.address)).size!==roles.length ||
    wallets.some((w,i)=>w.role!==roles[i]||new Wallet(w.privateKey).address!==w.address)) throw Error();
  if(process.argv[2]==='handover'){
    const recipient=process.argv[3];
    if(!/^age1[a-z0-9]+$/.test(recipient)) throw Error();
    const names=(await readdir(dir)).filter(name=>/^[a-z0-9-]*note[a-z0-9-]*\.age$/.test(name)).sort(),notes=[];
    for(const name of names){
      const status=await lstat(join(dir,name));
      if(!status.isFile()||status.uid!==process.getuid()||(status.mode&0o077))throw Error();
      notes.push({name,note:JSON.parse(await dec.decrypt(await readFile(join(dir,name)),'text'))});
    }
    await save('owner.age',await encryptOwnerBundle({chainId,wallets},notes,recipient));
  }
  console.log(JSON.stringify({chainId,verifiedRoles:wallets.length,deployer:wallets[0].address,ownerExport:process.argv[2]==='handover'}));
}
main().catch(()=>{console.error('Vault operation failed. Check permissions, existing files and recipient.');process.exitCode=1});
