// Local-only synthetic custody check. A temporary recipient is held in memory;
// this is not an owner handover and does not write keys, notes or ciphertext.
import {readFile,readdir,lstat,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import * as age from 'age-encryption';
import {encryptOwnerBundle} from '../ops/lib/owner-handover.js';

const dir=join(homedir(),'.local/state/convene-97'),status=await lstat(dir);
if(!status.isDirectory()||status.uid!==process.getuid()||(status.mode&0o077))throw Error('Vault permissions');
const local=new age.Decrypter();local.addIdentity(await readFile(join(dir,'local.identity'),'utf8'));
const vault=JSON.parse(await local.decrypt(await readFile(join(dir,'roles.age')),'text'));
const names=(await readdir(dir)).filter(name=>/^[a-z0-9-]*note[a-z0-9-]*\.age$/.test(name)).sort(),notes=[];
for(const name of names){
 const info=await lstat(join(dir,name));if(!info.isFile()||info.uid!==process.getuid()||(info.mode&0o077))throw Error('Note permissions');
 notes.push({name,note:JSON.parse(await local.decrypt(await readFile(join(dir,name)),'text'))});
}
const identity=await age.generateIdentity(),cipher=await encryptOwnerBundle(vault,notes,await age.identityToRecipient(identity));
const owner=new age.Decrypter();owner.addIdentity(identity);
const opened=JSON.parse(await owner.decrypt(cipher,'text'));
if(JSON.stringify(opened.wallets)!==JSON.stringify(vault.wallets)||JSON.stringify(opened.notes)!==JSON.stringify(notes))throw Error('Bundle mismatch');
await writeFile('evidence/deployments/owner-bundle-local-check.json',JSON.stringify({chainId:97,walletCount:vault.wallets.length,noteCount:notes.length,ephemeralRecipient:true,ownerHandover:false,ciphertextPersisted:false},null,2)+'\n');
console.log('PASS: local wallet and note bundle round trip with a temporary recipient; owner handover remains outstanding');
