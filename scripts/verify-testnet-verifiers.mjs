import {JsonRpcProvider,Contract} from 'ethers';
import {readFileSync,writeFileSync} from 'node:fs';
const p=new JsonRpcProvider('http://127.0.0.1:18549',97,{staticNetwork:true});
const c=JSON.parse(readFileSync('evidence/deployments/testnet-configuration.json'));
const names=['enroll0','consent','d0-0','reclaim','launch0','disclose'];let out=[];
for(let i=0;i<names.length;i++){
 const name=names[i];const proof='0x'+readFileSync('contracts/fixtures/'+name+'.proof').toString('hex');
 const inputs=readFileSync('contracts/fixtures/'+name+'.pub').toString('hex').match(/.{64}/g).map(s=>'0x'+s);
 const v=new Contract(c.suite[i],['function verify(bytes,bytes32[]) view returns(bool)'],p);
 const valid=await v.verify(proof,inputs);let bad=false;
 inputs[0]='0x'+(BigInt(inputs[0])^1n).toString(16).padStart(64,'0');try{bad=await v.verify(proof,inputs)}catch{}
 if(!valid||bad)throw Error('verifier mismatch');out.push({name,address:c.suite[i],valid,mutatedAccepted:bad});console.log(name,'passed');
}
writeFileSync('evidence/deployments/testnet-verifier-calls.json',JSON.stringify({chainId:97,block:await p.getBlockNumber(),results:out},null,2)+'\n');p.destroy();
