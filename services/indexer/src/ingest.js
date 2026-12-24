// A bounded public-log poller. A provider can lie or omit logs. The caller must
// use a trusted provider and reconcile independently before relying on results.
const hex=n=>'0x'+n.toString(16);
const number=value=>{
  if(typeof value!=='string'||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(value))throw Error('Invalid RPC quantity');
  const n=Number(BigInt(value));if(!Number.isSafeInteger(n))throw Error('RPC quantity too large');return n;
};
const normalize=log=>({blockNumber:number(log.blockNumber),blockHash:log.blockHash,transactionHash:log.transactionHash,
  transactionIndex:number(log.transactionIndex),logIndex:number(log.logIndex),address:log.address,topics:log.topics,data:log.data});
export async function pollChain(store,provider,addresses,{maxBlocks=128,secondProvider}={}){
  if(!Array.isArray(addresses)||addresses.length<1||addresses.some(a=>!/^0x[0-9a-f]{40}$/.test(a))||new Set(addresses).size!==addresses.length)throw Error('Invalid watched addresses');
  if(!Number.isSafeInteger(maxBlocks)||maxBlocks<1||maxBlocks>1024)throw Error('Invalid batch bound');
  if(secondProvider&&(secondProvider===provider||typeof secondProvider.send!=='function'))throw Error('Invalid comparison provider');
  if(await provider.send('eth_chainId',[])!=='0x61'||(secondProvider&&await secondProvider.send('eth_chainId',[])!=='0x61'))throw Error('Expected BSC Testnet');
  store.bindAddresses(addresses);
  const state=store.snapshot(),head=number(await provider.send('eth_blockNumber',[]));
  const tip=state.blocks.at(-1)?.number??state.anchor.number;
  if(head<tip)throw Error('Provider head behind local checkpoint');
  let ancestor=tip;
  while(ancestor>state.anchor.number){
    const local=state.blocks[ancestor-state.anchor.number-1];
    const remote=await provider.send('eth_getBlockByNumber',[hex(ancestor),false]);
    if(!remote||number(remote.number)!==ancestor)throw Error('Missing RPC block');
    if(remote.hash===local.hash)break;
    ancestor--;
  }
  const anchor=await provider.send('eth_getBlockByNumber',[hex(ancestor),false]);
  const expected=ancestor===state.anchor.number?state.anchor.hash:state.blocks[ancestor-state.anchor.number-1].hash;
  if(!anchor||number(anchor.number)!==ancestor||anchor.hash!==expected)throw Error('Anchor mismatch: resync required');
  if(secondProvider){const secondAnchor=await secondProvider.send('eth_getBlockByNumber',[hex(ancestor),false]);if(!secondAnchor||number(secondAnchor.number)!==ancestor||secondAnchor.hash!==anchor.hash)throw Error('Provider anchor mismatch');}
  const end=Math.min(head,ancestor+maxBlocks);
  if(end<tip)throw Error('Reorganization exceeds batch bound');
  if(end===ancestor)return {added:0,removed:0,tip:ancestor};
  const raw=await provider.send('eth_getLogs',[{fromBlock:hex(ancestor+1),toBlock:hex(end),address:addresses}]);
  if(!Array.isArray(raw))throw Error('Invalid RPC logs');
  const grouped=new Map();
  for(const item of raw){
    if(item.removed===true)throw Error('Removed log in canonical query');
    const log=normalize(item);
    if(log.blockNumber<=ancestor||log.blockNumber>end||!addresses.includes(log.address))throw Error('Unexpected log');
    const list=grouped.get(log.blockNumber)??[];list.push(log);grouped.set(log.blockNumber,list);
  }
  if(secondProvider){
    const secondRaw=await secondProvider.send('eth_getLogs',[{fromBlock:hex(ancestor+1),toBlock:hex(end),address:addresses}]);
    if(!Array.isArray(secondRaw)||secondRaw.some(log=>log.removed===true))throw Error('Invalid comparison logs');
    const secondLogs=secondRaw.map(normalize);
    const order=(a,b)=>a.blockNumber-b.blockNumber||a.logIndex-b.logIndex;
    const primaryLogs=[...grouped.values()].flat().sort(order);
    secondLogs.sort(order);
    if(JSON.stringify(primaryLogs)!==JSON.stringify(secondLogs))throw Error('Providers disagree on logs');
  }
  const candidate=[];
  for(let n=ancestor+1;n<=end;n++){
    const b=await provider.send('eth_getBlockByNumber',[hex(n),false]);
    if(!b||number(b.number)!==n)throw Error('Missing RPC block');
    if(secondProvider){const compare=await secondProvider.send('eth_getBlockByNumber',[hex(n),false]);if(!compare||number(compare.number)!==n||compare.hash!==b.hash||compare.parentHash!==b.parentHash)throw Error('Providers disagree on blocks');}
    candidate.push({number:n,hash:b.hash,parentHash:b.parentHash,logs:grouped.get(n)??[]});
  }
  // A reorg during the poll must not commit a mixed snapshot.
  const last=await provider.send('eth_getBlockByNumber',[hex(end),false]);
  if(!last||number(last.number)!==end||last.hash!==candidate.at(-1).hash||await provider.send('eth_chainId',[])!=='0x61')throw Error('RPC snapshot changed');
  if(secondProvider){const check=await secondProvider.send('eth_getBlockByNumber',[hex(end),false]);if(!check||number(check.number)!==end||check.hash!==last.hash||await secondProvider.send('eth_chainId',[])!=='0x61')throw Error('Comparison snapshot changed');}
  const result=store.apply(candidate);
  return {added:result.added.length,removed:result.removed.length,tip:end};
}
