import {Contract,keccak256,getAddress} from 'ethers';
import {policyDomain,PORTAL,outcomeLeaves} from './protocol.js';
import {tree} from './notes.js';

// Read the whole round on a single public block. No participant identifier,
// membership query, wallet address or nullifier is supplied to the provider.
export async function readRound(provider,abi,launcher,pins,depth=12){
  if(await provider.send('eth_chainId',[])!=='0x61' || !Number.isSafeInteger(depth)||depth<1)throw Error('Expected chain 97');
  const head=Number(BigInt(await provider.send('eth_blockNumber',[])));
  const blockTag=head-depth;
  const block=await provider.getBlock(blockTag);
  if(!block?.hash)throw Error('Missing snapshot block');
  const portal=new Contract(PORTAL,['function getLauncher(address) view returns (address)'],provider);
  const round=new Contract(getAddress(launcher),abi,provider);
  const get=(fn,...args)=>round[fn](...args,{blockTag});
  async function pin(addr){
    const code=await provider.getCode(addr,blockTag);
    if(code==='0x'||keccak256(code)!==pins.runtime[getAddress(addr)])throw Error('Unknown contract code');
  }
  if(getAddress(pins.launcher)!==round.target||getAddress(pins.factory)!==await portal.getLauncher(launcher,{blockTag})) throw Error('Unregistered launcher');
  await Promise.all([pin(PORTAL),pin(pins.factory),pin(round.target)]);
  const [policy,creator,config,phase,mask,answered,pass,frozen,issuerRoot,outcome,token,size,rotations,hasher,factory]=await Promise.all(
    ['policy','creator','config','phase','mask','answered','pass','frozen','issuerRoot','outcome','token','size','rotations','hasher','factory'].map(fn=>get(fn)));
  if(size>8n||rotations>8n||factory!==getAddress(pins.factory)||policy!==policyDomain(launcher,config,creator)||policy!==BigInt(pins.policy))throw Error('Unexpected policy');
  const all=(n,f)=>Promise.all(Array.from({length:Number(n)},(_,i)=>f(i)));
  await Promise.all([pin(hasher),all(6,async i=>pin(await get('verifiers',i)))]);
  const roots=await all(2,b=>get('fundingRoot',b));
  const deposits=await all(2,async b=>{
    const count=await get('deposited',b);
    if(count>16n)throw Error('Inventory exceeds bound');
    const leaves=await all(count,i=>get('deposits',b,i));
    if((count?tree(leaves).root:0n)!==roots[b])throw Error('Incomplete bucket');
    return leaves;
  });
  const seats=await all(size,async i=>{
    const [role,bucket,revision,condition,owner,output]=await get('seats',i);
    return {role:Number(role),bucket:Number(bucket),revision:Number(revision),condition,owner,output};
  });
  const credits=await all(rotations,async i=>{
    const [bucket,output]=await get('credits',i);
    return {bucket:Number(bucket),output};
  });
  const {cutoff,unit,legacy,legacyUnit,allocation,conversion,batch}=config;
  const snapshot={policy,launcher,creator,phase:Number(phase),mask:Number(mask),answered:Number(answered),pass:Number(pass),frozen,
    issuerRoot,outcome,token,roots,deposits,seats,credits,cutoff,unit,legacy,legacyUnit,allocation,conversion,batch:Number(batch),
    height:blockTag,hash:block.hash,timestamp:BigInt(block.timestamp)};
  if(phase>=4n)outcomeLeaves(snapshot);
  const latest=await provider.send('eth_getBlockByNumber',['0x'+blockTag.toString(16),false]);
  if(latest?.hash!==block.hash || await provider.send('eth_chainId',[])!=='0x61')throw Error('Snapshot orphaned');
  return snapshot;
}
