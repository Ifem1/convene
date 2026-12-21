const {chromium}=require('playwright');
const {readFileSync,writeFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.resolve(__dirname,'../dist');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{
  const context=await browser.newContext();
  const requests=[],violations=[];
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);
   if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)){
     violations.push('unexpected request');return route.abort();
   }
   requests.push(url.pathname);
   return route.fulfill({path:file});
  });
  const page=await context.newPage();
  page.on('pageerror',()=>violations.push('pageerror'));
  page.on('console',e=>{if(e.type()==='error')violations.push('console error')});
  await page.goto('https://convene.test/index.html');
  const publicBytes=readFileSync('contracts/fixtures/d0-0.pub');
  const words=Array.from({length:16},(_,i)=>BigInt('0x'+publicBytes.subarray(i*32,i*32+32).toString('hex')).toString());
  const trials=Number(process.env.TRIALS||1);
  const result=await page.evaluate(async({a,trials})=>{
    const worker=new Worker('/prover.js',{type:'module'});
    const run=params=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('timeout')),120000);
      worker.onerror=()=>reject(Error('worker'));
      worker.onmessage=e=>{clearTimeout(timer);resolve(e.data);};
      worker.postMessage({kind:'decision',params});
    });
    const params={chain:a[0],launcher:a[1],version:a[2],policy:a[3],frozen:a[4],pass:a[5],mask_hash:a[6],counts:a.slice(7,11),
      total_quote:a[11],slot:a[12],revision:a[13],condition:a[14],result:true,thresholds:[0,1,0,0],minimum:0,salt:7};
    const times=[];
    let proof;
    for(let i=0;i<trials;i++){
      const start=performance.now();
      const r=await run(params);
      if(r.error)throw Error(r.error);
      if(!a.every((x,j)=>BigInt(x)===BigInt(r.publicInputs[j]))) throw Error('input mismatch');
      times.push(performance.now()-start);
      proof=Array.from(r.proof);
    }
    if(!(await run({...params,result:false})).error)throw Error('accepted incorrect bit');
    worker.terminate();
    return {proof,times};
  },{a:words,trials});
  assert.deepEqual(violations,[]);
  assert.equal(result.proof.length,7232);
  writeFileSync('contracts/fixtures/browser.proof',Buffer.from(result.proof));
  writeFileSync('contracts/fixtures/browser.pub',publicBytes);
  const log={browser:browser.version(),requests,violations,ms:result.times,bytes:result.proof.length};
  writeFileSync('evidence/proofs/browser.json',JSON.stringify(log,null,2)+'\n');
  console.log(log);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
