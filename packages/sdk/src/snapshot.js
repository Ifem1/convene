import {Contract,keccak256,getAddress} from 'ethers';
import {policyDomain,PORTAL,outcomeLeaves} from './protocol.js';
import {tree} from './notes.js';

// Read the whole round on a single public block. No participant identifier,
// membership query, wallet address or nullifier is supplied to the provider.
export async function readRound(provider,abi,launcher,pins,depth=12){
  if(await provider.send('eth_chainId',[])!=='0x61' || !Number.isSafeInteger(depth)||depth<1)throw Error('Expected chain 97');
  const head=Number(BigInt(await provider.send('eth_blockNumber',[])));
  if(!Number.isSafeInteger(head)||head<depth)throw Error('Invalid snapshot height');
  return readRoundAt(provider,abi,launcher,pins,head-depth);
}

// Callers that select a fixed height must establish their own confirmation
// depth. This function validates the full state at that one canonical block.
export async function readRoundAt(provider,abi,launcher,pins,blockTag){
  if(await provider.send('eth_chainId',[])!=='0x61'||pins?.chainId!==97||!Number.isSafeInteger(blockTag)||blockTag<0)throw Error('Expected chain 97');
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
  // The Portal is a proxy: checking only its runtime does not pin its implementation.
  const slot='0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
  const implementationWord=await provider.getStorage(PORTAL,slot,blockTag);
  if(!/^0x[0-9a-fA-F]{64}$/.test(implementationWord))throw Error('Invalid Portal implementation slot');
  const implementation=getAddress('0x'+implementationWord.slice(-40));
  if(implementation!==getAddress(pins.portalImplementation))throw Error('Portal implementation changed');
  await pin(implementation);
  const factoryContract=new Contract(getAddress(pins.factory),['function implementation() view returns(address)'],provider);
  const roundImplementation=await factoryContract.implementation({blockTag});
  if(roundImplementation!==getAddress(pins.implementation))throw Error('Round implementation changed');
  await pin(roundImplementation);
  const [policy,creator,config,phase,mask,answered,pass,frozen,issuerRoot,outcome,token,size,rotations,hasher,factory,paused,pool,reserve,remaining,legacyLocked,deadline]=await Promise.all(
    ['policy','creator','config','phase','mask','answered','pass','frozen','issuerRoot','outcome','token','size','rotations','hasher','factory','paused','pool','reserve','remaining','legacyLocked','deadline'].map(fn=>get(fn)));
  if(size>8n||rotations>8n||factory!==getAddress(pins.factory)||policy!==policyDomain(launcher,config,creator)||policy!==BigInt(pins.policy))throw Error('Unexpected policy');
  const all=(n,f)=>Promise.all(Array.from({length:Number(n)},(_,i)=>f(i)));
  if(!Array.isArray(pins.libraries)||pins.libraries.length!==13||new Set(pins.libraries.map(getAddress)).size!==13)throw Error('Incomplete verifier library pins');
  await Promise.all([pin(hasher),all(6,async i=>pin(await get('verifiers',i))),...pins.libraries.map(pin)]);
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
  const {issuer,trustee,authority,salt,meta,window,enrollment,cutoff,unit,legacy,legacyUnit,allocation,conversion,batch,minima,floor,name,symbol}=config;
  const snapshot={policy,launcher,creator,paused,phase:Number(phase),mask:Number(mask),answered:Number(answered),pass:Number(pass),frozen,
    issuerRoot,outcome,token,roots,deposits,seats,credits,cutoff,unit,legacy,legacyUnit,allocation,conversion,batch:Number(batch),
    issuer,trustee,authority,salt,meta,window,enrollment,minima:Array.from(minima,Number),floor,name,symbol,pool,reserve,remaining,legacyLocked,deadline,height:blockTag,hash:block.hash,timestamp:BigInt(block.timestamp)};
  if(phase>=4n)outcomeLeaves(snapshot);
  const latest=await provider.send('eth_getBlockByNumber',['0x'+blockTag.toString(16),false]);
  if(latest?.hash!==block.hash || await provider.send('eth_chainId',[])!=='0x61')throw Error('Snapshot orphaned');
  return snapshot;
}

// Compare the entire public snapshot at one common block. Matching RPCs may be
// jointly operated or equally dishonest; this is not a state proof or finality.
export async function readMatchedRound(primary,secondary,abi,launcher,pins,depth=12){
  if(!secondary||secondary===primary||!Number.isSafeInteger(depth)||depth<1)throw Error('Expected two round sources');
  const heads=await Promise.all([primary,secondary].map(async p=>Number(BigInt(await p.send('eth_blockNumber',[])))));
  if(heads.some(head=>!Number.isSafeInteger(head)||head<depth))throw Error('Invalid snapshot height');
  const height=Math.min(...heads)-depth;
  const [first,second]=await Promise.all([readRoundAt(primary,abi,launcher,pins,height),readRoundAt(secondary,abi,launcher,pins,height)]);
  const encode=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v);
  if(encode(first)!==encode(second))throw Error('Round sources disagree');
  const blocks=await Promise.all([primary,secondary].map(p=>p.getBlock(height)));
  if(blocks.some(block=>!block||block.hash!==first.hash)||await primary.send('eth_chainId',[])!=='0x61'||await secondary.send('eth_chainId',[])!=='0x61')throw Error('Round snapshot changed');
  return first;
}
