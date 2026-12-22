// Synthetic public vectors only. No user notes, keys, or remote prover.
const {chromium}=require('playwright');
const {build}=require('esbuild');
const {readFileSync,writeFileSync}=require('node:fs');
const {cpus,totalmem}=require('node:os');
const {execFileSync}=require('node:child_process');
const path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve('dist'),output='evidence/proofs/browser-paths.json';
const words=name=>readFileSync('contracts/fixtures/'+name+'.pub').toString('hex').match(/.{64}/g).map(x=>BigInt('0x'+x));
(async()=>{
 const count=Number(process.env.TRIALS||30);if(!Number.isInteger(count)||count<1||count>100)throw Error('Invalid trial count');
 const {outputFiles}=await build({stdin:{contents:"export * from './packages/sdk/src/notes.js';export * from './packages/sdk/src/protocol.js';",resolveDir:process.cwd()},format:'esm',write:false,bundle:true,platform:'browser'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 const results={version:1,revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),node:process.version,browser:browser.version(),cpu:cpus()[0].model,reportedHostMemoryBytes:totalmem(),environment:'headless Chromium on the same cloud host, one proof worker, intercepted local assets',method:'one cold warm-up; requested number of sequential samples per relation in round-robin order; enrollment and decision cycle eight synthetic statements, other paths vary one public field each time; timings include witness generation, proof generation and local proof verification',requestedTrialsPerRelation:count,raw:[],errors:[],completed:false};
 const save=()=>writeFileSync(output,JSON.stringify(results,null,2)+'\n');
 try{
  const context=await browser.newContext(),page=await context.newPage();
  await context.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);
   if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)){results.errors.push('unexpected request');return route.abort();}
   return url.pathname==='/test-sdk.js'?route.fulfill({body:Buffer.from(outputFiles[0].contents),contentType:'text/javascript'}):route.fulfill({path:file});
  });
  page.on('pageerror',()=>results.errors.push('page error'));
  await page.exposeFunction('saveBenchmark',record=>{results.raw.push(record);save();if(results.raw.length%18===0)console.log('Completed '+results.raw.length+' measured proofs');});
  await page.goto('https://convene.test/studio.html',{waitUntil:'domcontentloaded'});
  await page.evaluate(async({a,outcome,count})=>{
   const sdk=await import('/test-sdk.js'),{h,tree,rights,funding}=sdk;
   const worker=new Worker('/prover.js',{type:'module'}),unit=10n**18n,expiry=2000100000n;
   const s={launcher:a[1],policy:a[3],cutoff:2000000000n,batch:3,unit:2n*unit,legacyUnit:unit,allocation:62500n*unit,conversion:62500n*unit,token:0x948993af7121aA6a47CD5B37F00c634371F87777n,legacy:0xae13d989daC2f0dEbFf460aC112a837C89BAa7cdn,seats:[],credits:[],deposits:[[],[]]};
   const roles=[0,0,1,2,2,3,3,3,0,2],credentials=[];
   const notes=roles.map((role,i)=>{const b=BigInt(100*i),n={policy:s.policy,bucket:Number(role===3),secret:b+1n,blind:b+2n,owner_key:b+3n,terminal:b+4n,holder:b+5n,refund_key:b+6n,salt:i===8?7n:b+7n,minimum:0n,thresholds:i===2?[2,0,0,0]:[0,1,0,0]};s.deposits[n.bucket].push(funding(n).leaf);credentials.push(sdk.credential(s.policy,h(10,s.policy,n.holder),role,expiry));return n;});
   s.roots=s.deposits.map(x=>tree(x).root);s.issuerRoot=tree(credentials).root;
   const enroll=Array.from({length:8},(_,i)=>sdk.enrollment(s,notes[i],roles[i],expiry,credentials));
   for(let i=0;i<8;i++)s.seats.push({role:roles[i],revision:0,bucket:notes[i].bucket,condition:sdk.condition(notes[i],i),...rights(notes[i])});
   const fresh=sdk.enrollment(s,notes[8],0,expiry,credentials,0);
   const consents=Array.from({length:count},(_,i)=>sdk.consent(s,notes[0],0,fresh,s.cutoff-1n-BigInt(i)));
   const auth=consents[0];s.credits.push({bucket:0,output:auth.refund});Object.assign(s.seats[0],rights(notes[8]),{revision:1});
   Object.assign(s,{mask:255,answered:0,pass:0,frozen:a[4]});
   const active=[8,1,2,3,4,5,6,7],decisions=active.map((i,slot)=>sdk.decision(s,notes[i],slot));
   s.phase=4;s.outcome=outcome;
   const types=['enroll','consent','decision','redeem','reclaim','disclose'];
   const params=(kind,i)=>kind==='enroll'?enroll[i%8]:kind==='consent'?consents[i]:kind==='decision'?decisions[i%8]:kind==='redeem'?sdk.redeem(s,notes[active[i%8]],0xabc201+i,expiry):kind==='reclaim'?sdk.reclaim(s,notes[9],0xabc300+i,expiry):sdk.disclose(s,notes[5],{audience:101n+BigInt(i),purpose:102n,challenge:103n,expiry});
   const run=(kind,p)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('proof timeout')),120000);worker.onerror=()=>{clearTimeout(timer);reject(Error('worker failed'));};worker.onmessage=({data})=>{clearTimeout(timer);if(data.error)reject(Error('proof failed at '+data.error));else resolve(data);};worker.postMessage({kind,params:p});});
   try{
    const start=performance.now(),cold=await run('enroll',params('enroll',0));await window.saveBenchmark({kind:'warmup',trial:0,ms:performance.now()-start,bytes:cold.proof.length});
    for(let i=0;i<count;i++)for(const kind of types){const started=performance.now();try{const r=await run(kind,params(kind,i));await window.saveBenchmark({kind,trial:i,ms:performance.now()-started,bytes:r.proof.length,verified:true});}catch(error){await window.saveBenchmark({kind,trial:i,ms:performance.now()-started,verified:false,error:String(error.message)});throw error;}}
   }finally{worker.terminate();}
  },{a:words('d0-0'),outcome:words('launch0')[1],count});
  assert.deepEqual(results.errors,[]);assert.equal(results.raw.length,1+6*count);
  for(const kind of ['enroll','consent','decision','redeem','reclaim','disclose']){
   const times=results.raw.filter(x=>x.kind===kind&&x.verified).map(x=>x.ms).sort((a,b)=>a-b);
   assert.equal(times.length,count);results[kind]={count,medianMs:times[Math.ceil(count*.5)-1],p95Ms:times[Math.ceil(count*.95)-1],minMs:times[0],maxMs:times.at(-1),bytes:results.raw.find(x=>x.kind===kind).bytes};
  }
  results.completed=true;save();console.log('PASS: six browser proof paths, '+count+' samples each');
 }catch(e){results.errors.push(String(e.message));save();throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
