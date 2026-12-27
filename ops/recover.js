// Prepare a recipient-bound transaction offline after fetching public state.
// The caller chooses a trusted RPC and previously authenticated deployment manifest.
// Read the passphrase on fd 3, never through argv or environment variables.
import { readFileSync, writeFileSync } from 'node:fs';
import { JsonRpcProvider, Interface, getAddress } from 'ethers';
import { readRound } from '../packages/sdk/src/snapshot.js';
import { restoreNote } from '../packages/sdk/src/notes.js';
import { reclaim, redeem } from '../packages/sdk/src/protocol.js';
import { recoveryCandidate } from '../packages/sdk/src/recovery-candidate.js';
import { proveLocal } from '../packages/sdk/src/local-prover.js';
import abi from '../contracts/Convene.abi.json' with {type:'json'};

async function main(){
  const [manifestFile,encryptedFile,requestedMethod,destination,output]=process.argv.slice(2);
  if(!['auto','unused','allocation','refund','departed'].includes(requestedMethod) || !output)throw Error();
  const recipient=getAddress(destination);
  const pins=JSON.parse(readFileSync(manifestFile,'utf8'));
  if(pins.chainId!==97 || !process.env.BSC_TESTNET_RPC)throw Error();
  const provider=new JsonRpcProvider(process.env.BSC_TESTNET_RPC,97,{batchMaxCount:8,cacheTimeout:-1});
  let snapshot;
  try{snapshot=await readRound(provider,abi,pins.launcher,pins);} finally{provider.destroy();}
  const expiry=snapshot.timestamp+3600n;
  const note=await restoreNote(JSON.parse(readFileSync(encryptedFile,'utf8')),readFileSync(3,'utf8').replace(/\r?\n$/,''),snapshot.policy);
  const candidate=requestedMethod==='auto'?recoveryCandidate(snapshot,note):null;
  const method=candidate?.method??requestedMethod;
  if(!['unused','allocation','refund','departed'].includes(method))throw Error('No recovery transaction currently available');
  if(method==='unused' && snapshot.phase!==5 && snapshot.timestamp<snapshot.cutoff)throw Error();
  const kind=method==='unused'?'reclaim':'redeem';
  const params=kind==='reclaim'?reclaim(snapshot,note,recipient,expiry):redeem(snapshot,note,recipient,expiry,method==='departed');
  if(Boolean(params.branch)!==(method==='allocation'))throw Error();
  const proof=await proveLocal(kind,params);
  const data=new Interface(abi).encodeFunctionData(kind,[proof]);
  const tx={chainId:97,to:snapshot.launcher,value:'0x0',data};
  writeFileSync(output,JSON.stringify({tx,recipient,amount:String(params.amount),asset:String(params.asset),expiry:String(expiry),
    blockHash:snapshot.hash,method,spendStatus:'unknown'},null,2),{mode:0o600,flag:'wx'});
  console.log('Unsigned chain-97 request saved. Spend status is unknown; verify current state, recipient, asset, amount, fees and deployment before submission.');
}
main().catch(()=>{console.error('Recovery failed. Check the pinned round, RPC, outcome, encrypted note, passphrase and output path.');process.exitCode=1});
