// Two matching public RPC responses are a consistency check, not proof of
// provider independence, completeness, finality, or partner permission.
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
export function comparePreflights(first,second){
 if(!first||!second||first.chainId!==97||second.chainId!==97||!Number.isSafeInteger(first.block)||first.block<0||
    typeof first.blockHash!=='string'||!/^0x[0-9a-f]{64}$/i.test(first.blockHash))throw Error('Invalid preflight');
 const {gasPriceWei:gasA,...a}=first,{gasPriceWei:gasB,...b}=second;
 if(!/^(0|[1-9][0-9]*)$/.test(gasA)||!/^(0|[1-9][0-9]*)$/.test(gasB)||JSON.stringify(canonical(a))!==JSON.stringify(canonical(b)))throw Error('Preflight sources disagree');
 return {chainId:97,block:first.block,blockHash:first.blockHash,registrationSimulation:first.registrationSimulation,
  pinnedRuntimeCount:first.pinnedRuntimeCount,deployerBalanceWei:first.deployerBalanceWei,budget:first.budget,
  snapshot:a,gasPriceObservationsWei:[gasA,gasB],sourcesMatch:true,
  limitations:'Matching RPC responses are not state proofs or evidence of independent operators; providers can share errors or omit data. Registration simulation is not a launch, permission guarantee, settlement verification or authorization to spend. Gas prices are unpinned observations and can change.'};
}
