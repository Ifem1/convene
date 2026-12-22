import {readFile,writeFile} from 'node:fs/promises';import {JsonRpcProvider,Contract} from 'ethers';import abi from '../contracts/Convene.abi.json' with {type:'json'};
const p=new JsonRpcProvider(process.env.CONVENE_TESTNET_RPC??'http://127.0.0.1:18549',97,{staticNetwork:true,cacheTimeout:-1});if(await p.send('eth_chainId',[])!=='0x61')throw Error('Wrong chain');
const ev=JSON.parse(await readFile('evidence/deployments/testnet-replacement-abort.json')),round=new Contract(ev.launcher,abi,p);
const tx=ev.transactions.find(x=>x.name==='consented replacement');if(!tx||tx.state!=='confirmed')throw Error('Replacement missing');
const [receipt,block,phase,size,rotations,seat,principal,balance]=await Promise.all([p.getTransactionReceipt(tx.hash),p.getBlock(tx.block),round.phase(),round.size(),round.rotations(),round.seats(0),round.principal(0),p.getBalance(ev.launcher)]);
if(!receipt||receipt.status!==1||receipt.blockHash!==block.hash||size!==3n||rotations!==1n||seat.revision!==1n||principal!==4000000000000000n||balance!==principal)throw Error('Progress mismatch');
const result={chainId:97,launcher:ev.launcher,replacementTx:tx.hash,replacementBlock:tx.block,phase:Number(phase),seats:Number(size),rotations:Number(rotations),slotVersion:Number(seat.revision),escrowWei:String(principal),sameHost:true};
await writeFile('evidence/deployments/testnet-replacement-progress.json',JSON.stringify(result,null,2)+'\n');console.log('PASS: confirmed replacement, current slot version and escrow balance');p.destroy();
