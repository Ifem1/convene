import {getCreate2Address,keccak256} from 'ethers';
const portal='0x000042108465206185A077Edc3F3fd2b49060000';
const init=keccak256('0x3d602d80600a3d3981f3363d3d373d3d3d363d737777c57ff7dc441c1715b2e36fa581c48b7822225af43d82803e903d91602b57fd5bf3');
let running=false;
self.onmessage=async({data})=>{
 if(data==='cancel'){running=false;return;}
 if(data!=='start'||running)return;running=true;
 try{
  const seed=new Uint8Array(32);crypto.getRandomValues(seed);
  let value=BigInt('0x'+Array.from(seed,x=>x.toString(16).padStart(2,'0')).join(''));seed.fill(0);
  for(let tried=0;running&&tried<1000000;tried++){
   const salt='0x'+value.toString(16).padStart(64,'0'),predicted=getCreate2Address(portal,salt,init);
   if(predicted.toLowerCase().endsWith('7777')){running=false;self.postMessage({salt,predicted,tried:tried+1});return;}
   value=(value+1n)%(1n<<256n);
   if(tried%2048===2047){self.postMessage({tried:tried+1});await new Promise(resolve=>setTimeout(resolve,0));}
  }
  if(running)self.postMessage({error:true});running=false;
 }catch{running=false;self.postMessage({error:true});}
};
