// Broadcast the exact fresh Foundry simulation from the isolated testnet vault.
// Persist public receipts incrementally. Never log or persist private key material.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import * as age from 'age-encryption';
import {JsonRpcProvider,Wallet,getAddress,keccak256} from 'ethers';
const rpc='http://127.0.0.1:18549';
const p=new JsonRpcProvider(rpc,97,{staticNetwork:true});
const dir=join(homedir(),'.local/state/convene-97');
const decryptor=new age.Decrypter();
decryptor.addIdentity(await readFile(join(dir,'local.identity'),'utf8'));
const vault=JSON.parse(await decryptor.decrypt(await readFile(join(dir,'roles.age')),'text'));
const role=vault.wallets.find(x=>x.role==='deployer');
const wallet=new Wallet(role.privateKey,p);
const address=getAddress('0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE');
const simulation=JSON.parse(await readFile('contracts/broadcast/Deploy.s.sol/97/dry-run/run-latest.json','utf8'));
if(vault.chainId!==97||wallet.address!==address||simulation.chain!==97||await p.send('eth_chainId',[])!=='0x61')throw Error('chain or signer mismatch');
const txs=simulation.transactions;
const initial=await p.getTransactionCount(address,'pending');
if(txs.length!==21||txs.some((x,i)=>getAddress(x.transaction.from)!==address||BigInt(x.transaction.chainId)!==97n||Number(BigInt(x.transaction.nonce))!==initial+i))throw Error('simulation or nonce mismatch');
const price=BigInt(await p.send('eth_gasPrice',[]));
const total=txs.reduce((sum,x)=>sum+BigInt(x.transaction.gas)*price,0n);
if(price>1000000000n||await p.getBalance(address)<total+1000000000000000n)throw Error('gas price or balance outside bounds');
await mkdir('evidence/deployments',{recursive:true});
const output='evidence/deployments/testnet-contracts.json';
const manifest={chainId:97,deployer:address,simulationCount:txs.length,gasPriceWei:String(price),transactions:[]};
await writeFile(output,JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
for (const entry of txs){
 if(await p.send('eth_chainId',[])!=='0x61')throw Error('chain changed');
 const tx=entry.transaction;
 const response=await wallet.sendTransaction({type:0,chainId:97,nonce:Number(BigInt(tx.nonce)),to:tx.to||undefined,data:tx.input,gasLimit:BigInt(tx.gas),gasPrice:price,value:0});
 const record={name:entry.contractName,predicted:entry.contractAddress,hash:response.hash,state:'submitted'};
 manifest.transactions.push(record);
 await writeFile(output,JSON.stringify(manifest,null,2)+'\n');
 console.log(record.name,record.hash);
 const receipt=await response.wait(2,120000);
 if(!receipt||receipt.status!==1)throw Error('transaction did not confirm successfully');
 const code=await p.getCode(entry.contractAddress,receipt.blockNumber);
 if(code==='0x')throw Error('deployed code missing');
 Object.assign(record,{state:'confirmed',block:receipt.blockNumber,blockHash:receipt.blockHash,gasUsed:String(receipt.gasUsed),runtimeHash:keccak256(code)});
 await writeFile(output,JSON.stringify(manifest,null,2)+'\n');
}
console.log('All simulated contract creations confirmed on chain 97.');
p.destroy();
