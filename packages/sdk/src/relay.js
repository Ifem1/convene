import {Interface,Wallet,getAddress,keccak256,randomBytes,hexlify,TypedDataEncoder} from 'ethers';
import abi from '../../../contracts/Convene.abi.json' with {type:'json'};

export const roundInterface=new Interface(abi);
export const relayTypes={Broadcast:[
  {name:'id',type:'bytes32'},{name:'calldataHash',type:'bytes32'},{name:'expires',type:'uint64'}]};
export const relayDomain=launcher=>({name:'Convene relay',version:'1',chainId:97,verifyingContract:getAddress(launcher)});
export const relayMessage=x=>({id:x.id,calldataHash:keccak256(x.data),expires:x.expires});
export const requestDigest=x=>TypedDataEncoder.hash(relayDomain(x.launcher),relayTypes,relayMessage(x));

// Each operation has a fresh authentication key. The contract independently
// verifies the holder proofs. This key never holds assets or identifies a wallet.
export async function relayEnvelope(launcher,method,evidence,expires){
  const signer=Wallet.createRandom();
  const data=roundInterface.encodeFunctionData(method,evidence);
  const request={id:hexlify(randomBytes(32)),launcher:getAddress(launcher),data,expires,signer:signer.address};
  return {...request,signature:await signer.signTypedData(relayDomain(launcher),relayTypes,relayMessage(request))};
}
