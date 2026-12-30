// Browser-local replay protection. Clearing browser data or using another
// device loses this history; it is not a globally shared replay registry.
import {matchDisclosureRequest} from '../../packages/sdk/src/disclosure.js';
const DB='convene-disclosure-requests-v1',STORE='requests';
function openDb(){return new Promise((resolve,reject)=>{
 const request=indexedDB.open(DB,1);
 request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:'challenge'});
 request.onerror=()=>reject(Error('Challenge storage unavailable'));
 request.onsuccess=()=>resolve(request.result);
});}
export async function saveDisclosureRequest(request){
 const db=await openDb();try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).add({challenge:request.challenge,request,used:false});
  tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(Error('Could not save request'));
 });}finally{db.close();}
}
// Read, compare and mark used in a single read-write transaction. Concurrent
// tabs on the same origin therefore cannot both consume the same request.
export async function consumeDisclosureRequest(receipt,now){
 const db=await openDb();try{return await new Promise((resolve,reject)=>{
  let accepted=false;const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),read=store.get(receipt.challenge.toLowerCase());
  read.onsuccess=()=>{try{const row=read.result;if(!row||row.used)throw Error('Unknown or used challenge');matchDisclosureRequest(row.request,receipt,now);row.used=true;store.put(row);accepted=true;}catch{tx.abort();}};
  tx.oncomplete=()=>accepted?resolve():reject(Error('Challenge not accepted'));
  tx.onabort=tx.onerror=()=>reject(Error('Challenge unavailable, mismatched or already used'));
 });}finally{db.close();}
}
