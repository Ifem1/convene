// Encrypted local transaction intents for a future synthetic journey. This is
// not a transaction authorizer: a caller must enforce policy and destinations.
import {join} from 'node:path';
import {getAddress} from 'ethers';
import {saveEncryptedJson,loadEncryptedJson} from './durable-dispatch.js';

const zero='0x0000000000000000000000000000000000000000';
function canonical(label,request){
 if(typeof label!=='string'||label.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label)||!request||request.chainId!==97||
    typeof request.data!=='string'||!/^0x(?:[0-9a-f]{2})*$/.test(request.data)||typeof request.value!=='string'||!/^(0|[1-9][0-9]*)$/.test(request.value))throw Error('Invalid transaction intent');
 const from=getAddress(request.from),to=getAddress(request.to),value=BigInt(request.value);
 if(from===zero||to===zero||value>=2n**256n)throw Error('Invalid transaction intent');
 return {version:1,chainId:97,label,from,to,data:request.data,value:String(value)};
}
export class IntentStore{
 constructor({dir,identity,recipient,validate}){
  if(!dir||!identity||!recipient||typeof validate!=='function')throw Error('Invalid intent store');
  Object.assign(this,{dir,identity,recipient,validate});
 }
 path(label){if(typeof label!=='string'||label.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(label))throw Error('Invalid intent label');return join(this.dir,'intent-'+label+'.age');}
 async load(label){
  const item=await loadEncryptedJson(this.path(label),this.identity);
  if(!item||item.version!==1||item.label!==label||Object.keys(item).sort().join()!==['version','chainId','label','from','to','data','value'].sort().join())throw Error('Invalid transaction intent');
  const tx=canonical(label,item);await this.validate(label,tx);return tx;
 }
 async getOrCreate(label,build){
  try{return await this.load(label);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(typeof build!=='function')throw Error('Missing intent builder');
  const item=canonical(label,await build());await this.validate(label,item);
  await saveEncryptedJson(this.path(label),item,this.recipient);
  // Verify the persisted ciphertext is readable before a transaction is signed.
  return this.load(label);
 }
 async validateDispatch(label,tx){
  const intent=await this.load(label);
  if(getAddress(tx.from)!==intent.from||getAddress(tx.to)!==intent.to||tx.data!==intent.data||BigInt(tx.value)!==BigInt(intent.value))throw Error('Transaction differs from encrypted intent');
 }
}
