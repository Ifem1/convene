import { Noir } from '@noir-lang/noir_js';
import { Barretenberg, BackendType, UltraHonkBackend, UltraHonkVerifierBackend } from '@aztec-foundation/bb.js';
import manifest from '../../circuits/protocol/public-inputs.json';

const options={verifierTarget:'evm'};
const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
async function load(name,pin) {
  const response=await fetch('/'+name,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
  if(!response.ok) throw Error();
  const data=new Uint8Array(await response.arrayBuffer());
  if(hex(new Uint8Array(await crypto.subtle.digest('SHA-256',data)))!==pin) throw Error();
  return data;
}
async function init(){
  const [pointsBuf,g2Point,assets,api]=await Promise.all([
    load('g1.bin','fad8203ae1fd103658d4bb33b2b4cf126a28352b5de4684737cff23cc15fb94b'),
    load('g2.bin','01797bfc4de5a96f0e516a9ea4537d18786dc30cb991aca4274c95822b69c32f'),
    load('relations.json',RELATIONS_HASH),
    Barretenberg.new({backend:BackendType.Wasm,threads:1,skipSrsInit:true})
  ]);
  await api.srsInitSrs({pointsBuf,numPoints:131072,g2Point});
  return {api,circuits:JSON.parse(new TextDecoder().decode(assets))};
}
const asInput=x=>Array.isArray(x)?x.map(asInput):typeof x==='boolean'?x:String(x);
let initialized;
self.onmessage=async ({data:{kind,params,record}})=>{
  let stage='loading';
  try{
    if(!Object.hasOwn(manifest,kind)) throw Error();
    const {api,circuits}=await (initialized??=init());
    const circuit=circuits[kind];
    const verificationKey=Uint8Array.from(atob(circuit.vk),c=>c.charCodeAt(0));
    const backend=new UltraHonkBackend(circuit.bytecode,api);
    let result=record;
    if(!record){
      stage='witness';
      const allowed=circuit.abi.parameters.map(x=>x.name);
      if(Object.keys(params).length!==allowed.length || !allowed.every(k=>Object.hasOwn(params,k))) throw Error();
      const inputs=Object.fromEntries(Object.entries(params).map(([k,v])=>[k,asInput(v)]));
      const {witness}=await new Noir(circuit).execute(inputs);
      stage='proving';
      try{result=await backend.generateProof(witness,options);}finally{witness.fill(0);}
      const expected=manifest[kind].flatMap(k=>params[k]);
      if(result.publicInputs.length!==expected.length || !expected.every((x,i)=>BigInt(x)===BigInt(result.publicInputs[i]))) throw Error();
    }
    stage='verification';
    const ok=await new UltraHonkVerifierBackend(api).verifyProof({...result,verificationKey},options);
    if(!ok) throw Error();
    self.postMessage({proof:result.proof,publicInputs:result.publicInputs});
  }catch{
    // Never forward prover exception text, partial witnesses or debug stacks.
    self.postMessage({error:stage});
  }
};
