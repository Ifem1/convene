// Read-only cross-check of a previously closed synthetic Testnet round. Both
// providers receive full public-state queries, never a participant's note.
import {readFile,writeFile} from 'node:fs/promises';
import {JsonRpcProvider} from 'ethers';
import abi from '../contracts/Convene.abi.json' with {type:'json'};
import {readMatchedRound} from '../packages/sdk/src/snapshot.js';

const primary=new JsonRpcProvider('http://127.0.0.1:18554',97,{staticNetwork:true,cacheTimeout:-1,batchMaxCount:4});
const secondary=new JsonRpcProvider('http://127.0.0.1:18556',97,{staticNetwork:true,cacheTimeout:-1,batchMaxCount:4});
try{
 const prior=JSON.parse(await readFile('evidence/deployments/testnet-cancellation-manifest.json'));
 const round=JSON.parse(await readFile('evidence/deployments/testnet-replacement-abort.json'));
 const pins={...prior,launcher:round.launcher,policy:round.policy,runtime:{...prior.runtime,[round.launcher]:prior.runtime[prior.launcher]}};
 const snapshot=await readMatchedRound(primary,secondary,abi,pins.launcher,pins,12);
 if(snapshot.phase!==5||snapshot.seats.length!==3||snapshot.credits.length!==1)throw Error('Unexpected historical synthetic round');
 await writeFile('evidence/deployments/matched-round-two-rpc.json',JSON.stringify({chainId:97,launcher:pins.launcher,height:snapshot.height,blockHash:snapshot.hash,
  providers:['PublicNode','BNB Testnet data-seed'],providerAdministrativeIndependence:'not established',fullPublicSnapshotMatched:true,
  phase:'cancelled',seatCount:snapshot.seats.length,creditCount:snapshot.credits.length,noteFilteredQueries:false,broadcast:false},null,2)+'\n');
 console.log('PASS: two RPCs agreed on the full public state of the closed synthetic round');
}finally{primary.destroy();secondary.destroy();}
