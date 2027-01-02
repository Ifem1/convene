// Fixed synthetic examples; this is a plaintext reference-model comparison,
// not a zero-knowledge proof, real user study or launch authorization.
import {writeFile} from 'node:fs/promises';
import {clearInventory,checkExternalCriteria} from '../packages/policy/src/clearing.js';
const roles=['liquidity','builder','community'];
const slot=(id,role,thresholds)=>({id,role,thresholds,quote:1n,minQuote:0n});
function group(liquidity,builder,community,{demanding=false}={}){
 return [...Array.from({length:liquidity},(_,i)=>slot('L'+i,'liquidity',[0,1,0])),...Array.from({length:builder},(_,i)=>slot('B'+i,'builder',[2,0,0])),...Array.from({length:community},(_,i)=>slot('C'+i,'community',demanding&&i===0?[2,0,6]:[2,0,0]))];
}
// Expected outcomes were defined before running the model. Funding-only checks
// the same 8-unit floor; canonical readiness additionally applies the example
// conditions and the same floor plus the example's public role minima.
const scenarios=[
 {id:'eight-ready',slots:group(2,1,5),expectedBaseline:true,expectedReady:true},
 {id:'eight-no-builder',slots:group(2,0,6),expectedBaseline:true,expectedReady:false},
 {id:'eight-one-liquidity',slots:group(1,1,6),expectedBaseline:true,expectedReady:false},
 {id:'eight-no-liquidity',slots:group(0,1,7),expectedBaseline:true,expectedReady:false},
 {id:'eight-one-demanding',slots:group(2,1,5,{demanding:true}),expectedBaseline:true,expectedReady:false},
 {id:'seven-ready-but-below-floor',slots:group(2,1,4),expectedBaseline:false,expectedReady:false},
 {id:'six-ready-but-below-floor',slots:group(2,1,3),expectedBaseline:false,expectedReady:false},
 {id:'four-ready-but-below-floor',slots:group(2,1,1),expectedBaseline:false,expectedReady:false},
 {id:'eight-extra-liquidity',slots:group(3,1,4),expectedBaseline:true,expectedReady:true},
];
const criteria={roleMinima:[2,1,0],minSeats:3,minQuote:8n,availableReserve:8n,requiredReserve:8n};
const rows=scenarios.map(({id,slots,expectedBaseline,expectedReady})=>{
 const baseline=slots.reduce((n,s)=>n+s.quote,0n)>=criteria.minQuote,result=clearInventory(roles,slots),checks=checkExternalCriteria(roles,slots,result.accepted,criteria),ready=Object.values(checks).every(Boolean);
 const decisions=result.passes.reduce((n,p)=>n+p.decisions.length,0),passes=result.passes.filter(p=>p.decisions.length).length;
 if(baseline!==expectedBaseline||ready!==expectedReady)throw Error('Synthetic scenario did not match its prespecified outcome: '+id);
 return {id,fundedSeats:slots.length,fundingUnits:slots.length,baseline,ready,expectedBaseline,expectedReady,acceptedSeats:result.accepted.length,passes,decisionInteractions:decisions};
});
const out={method:'synthetic fixed scenarios; funding-only threshold versus reference clearing plus public minima',baseline:'initial funding >= 8 units',qualification:'Examples are not representative of users, adoption, independently administered participants, proof performance or a production launch. Conditions are deliberately public synthetic inputs.',scenarios:rows,agreed:rows.filter(x=>x.baseline===x.ready).length,baselineMissedRequirements:rows.filter(x=>x.baseline&&!x.ready).length};
await writeFile('evidence/readiness-comparison.json',JSON.stringify(out,null,2)+'\n');console.log('PASS: '+rows.length+' prespecified synthetic readiness scenarios matched expected outcomes');
