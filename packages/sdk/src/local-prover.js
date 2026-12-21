// Node-only local proving, no remote witness transport or plaintext witness files.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Noir } from '@noir-lang/noir_js';
import { Barretenberg, BackendType, UltraHonkBackend, UltraHonkVerifierBackend } from '@aztec-foundation/bb.js';
import { hexlify } from 'ethers';
import circuits from '../../../circuits/protocol/relations.json' with {type:'json'};
import fields from '../../../circuits/protocol/public-inputs.json' with {type:'json'};

const encode=x=>Array.isArray(x)?x.map(encode):typeof x==='boolean'?x:String(x);
async function load(name,pin){
  const bytes=await readFile(new URL('../../../dist/'+name,import.meta.url));
  if(createHash('sha256').update(bytes).digest('hex')!==pin)throw Error('Setup data mismatch');
  return new Uint8Array(bytes);
}
export async function proveLocal(kind,params){
  if(!Object.hasOwn(fields,kind))throw Error('Unknown relation');
  const circuit=circuits[kind],options={verifierTarget:'evm'};
  const pointsBuf=await load('g1.bin','fad8203ae1fd103658d4bb33b2b4cf126a28352b5de4684737cff23cc15fb94b');
  const g2Point=await load('g2.bin','01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f');
  const api=await Barretenberg.new({backend:BackendType.Wasm,threads:1,skipSrsInit:true});
  try{
    await api.srsInitSrs({pointsBuf,numPoints:131072,g2Point});
    const inputs=Object.fromEntries(circuit.abi.parameters.map(({name})=>[name,encode(params[name])]));
    const {witness}=await new Noir(circuit).execute(inputs);
    const backend=new UltraHonkBackend(circuit.bytecode,api);
    let result;
    try{result=await backend.generateProof(witness,options);}finally{witness.fill(0);}
    const expected=fields[kind].flatMap(key=>params[key]).map(BigInt);
    if(expected.length!==result.publicInputs.length||!expected.every((x,i)=>x===BigInt(result.publicInputs[i])))throw Error();
    const verificationKey=new Uint8Array(Buffer.from(circuit.vk,'base64'));
    if(!await new UltraHonkVerifierBackend(api).verifyProof({...result,verificationKey},options)) throw Error();
    return {inputs:result.publicInputs,proof:hexlify(result.proof)};
  }catch{throw Error('Local proof failed');}
  finally{await api.destroy();}
}
