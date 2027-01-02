import {clearInventory} from './clearing.js';

// Fixed fictional inputs only. This explanatory reference model cannot prove
// private conditions, verify a deposit, or authorize a transaction.
const roles=['liquidity','builder','community'];
const make=(id,role)=>({id,role,quote:1n,minQuote:0n,thresholds:role==='liquidity'?[0,1,0]:[2,0,0]});
const ready=[make('a1','liquidity'),make('a2','liquidity'),make('a3','builder'),...Array.from({length:5},(_,i)=>make('a'+(i+4),'community'))];
const missing=[make('b1','liquidity'),make('b2','liquidity'),...Array.from({length:6},(_,i)=>make('b'+(i+3),'community'))];
function stages(slots){
 const result=clearInventory(roles,slots),states=[slots.map(s=>s.id)];let active=states[0];
 for(const pass of result.passes){const removed=new Set(pass.decisions.filter(d=>!d.keep).map(d=>d.id));if(removed.size){active=active.filter(id=>!removed.has(id));states.push(active);}}
 return states;
}
const groups=[{id:'ready',slots:ready,states:stages(ready)},{id:'missing',slots:missing,states:stages(missing)}];
const next=document.querySelector('#comparison-next'),reset=document.querySelector('#comparison-reset');let step=0;
function render(){
 for(const group of groups){
  const active=new Set(group.states[Math.min(step,group.states.length-1)]),container=document.querySelector('#'+group.id+'-seats');container.replaceChildren();
  for(const seat of group.slots){const node=document.createElement('span');node.className='comparison-seat '+seat.role+(active.has(seat.id)?'':' removed');node.textContent=seat.role==='liquidity'?'L':seat.role==='builder'?'B':'C';node.setAttribute('role','img');node.setAttribute('aria-label',seat.role+', '+(active.has(seat.id)?'active':'removed'));container.append(node);}
  document.querySelector('#'+group.id+'-count').textContent=active.size+' active';
  const status=document.querySelector('#'+group.id+'-status'),detail=document.querySelector('#'+group.id+'-detail');
  if(step===0){status.textContent='Conditions not checked';detail.textContent=group.id==='ready'?'The group starts with eight funded seats.':'The group starts with the same funding.';}
  else if(group.id==='ready'){status.textContent='Stable · all eight remain';detail.textContent='The builder and both liquidity seats are present.';}
  else if(step===1){status.textContent='Two liquidity seats leave';detail.textContent='Their shared example condition needs a builder.';}
  else{status.textContent='The remaining seats leave';detail.textContent='Without two liquidity seats, the community conditions are no longer met.';}
 }
 const label=document.querySelector('#comparison-step'),explanation=document.querySelector('#comparison-explanation');
 if(step===0){label.textContent='Starting point · both groups have eight funded seats';explanation.textContent='Liquidity seats need a builder. Community seats need two liquidity seats. The builder needs two liquidity seats.';}
 else if(step===1){label.textContent='Pass 1 · each group checks its conditions';explanation.textContent='Group B has no builder, so both liquidity seats leave together. Group A remains stable.';}
 else{label.textContent='Pass 2 · the change cascades';explanation.textContent='Group B now lacks the two liquidity seats its community needs. No seats remain; Group A stays unchanged.';}
 next.disabled=step>=2;reset.disabled=step===0;
}
next.addEventListener('click',()=>{if(step<2){step++;render();}});reset.addEventListener('click',()=>{step=0;render();});render();
