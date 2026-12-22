// Test-only synthetic notes. No production build imports this file.
const {chromium}=require('playwright');
const {build}=require('esbuild');
const {readFileSync,writeFileSync,mkdirSync}=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../dist');
const dir='evidence/proofs/chromium/';
mkdirSync(dir,{recursive:true});
const fixture=name=>readFileSync('contracts/fixtures/'+name);
const words=name=>fixture(name+'.pub').toString('hex').match(/.{64}/g).map(x=>BigInt('0x'+x));
(async()=>{
  const {outputFiles}=await build({stdin:{contents:"export * from './packages/sdk/src/notes.js';export * from './packages/sdk/src/protocol.js'",resolveDir:process.cwd()},format:'esm',write:false,bundle:true,platform:'browser'});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
  try{
    const errors=[],requests=[],ctx=await browser.newContext();
    await ctx.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);
      if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)){
        errors.push('unexpected request');return route.abort();
      }
      requests.push(url.pathname);
      if(url.pathname==='/test-sdk.js')return route.fulfill({body:Buffer.from(outputFiles[0].contents),contentType:'text/javascript'});
      return route.fulfill({path:file});
    });
    const page=await ctx.newPage();
    page.on('pageerror',()=>errors.push('page'));
    page.on('console',e=>{if(e.type()==='error')errors.push('console'); else if(e.text().startsWith('Synthetic proof started')) console.log(e.text());});
    console.log('Loading synthetic studio');
    await page.goto('https://convene.test/studio.html',{waitUntil:'domcontentloaded',timeout:20000});
    console.log('Loading synthetic SDK');
    const result=await page.evaluate(async({a,outcome})=>{
      const sdk=await import('/test-sdk.js');
      console.info('Synthetic proof started SDK ready');
      const {h,tree,rights,funding}=sdk;
      const worker=new Worker('/prover.js',{type:'module'});
      const proofs=[];
      const prove=async(name,kind,params)=>{
        console.info('Synthetic proof started',name);
        const start=performance.now();
        const r=await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('timeout')),90000);
          worker.onmessage=({data})=>{clearTimeout(timer);if(data.error)reject(Error(data.error));else resolve(data)};
          worker.onerror=()=>reject(Error('worker'));
          worker.postMessage({kind,params});
        });
        proofs.push({name,kind,ms:performance.now()-start,proof:Array.from(r.proof),inputs:r.publicInputs});
      };
      const unit=10n**18n,expiry=2000100000n;
      const s={launcher:a[1],policy:a[3],cutoff:2000000000n,batch:3,unit:2n*unit,legacyUnit:unit,
        allocation:62500n*unit,conversion:62500n*unit,token:0x948993af7121aA6a47CD5B37F00c634371F87777n,
        legacy:0xae13d989daC2f0dEbFf460aC112a837C89BAa7cdn,seats:[],credits:[],deposits:[[],[]]};
      const roles=[0,0,1,2,2,3,3,3,0,2],credentials=[];
      const notes=roles.map((role,i)=>{
        const base=BigInt(100*i);
        const n={policy:s.policy,bucket:Number(role===3),secret:base+1n,blind:base+2n,owner_key:base+3n,terminal:base+4n,
          holder:base+5n,refund_key:base+6n,salt:i===8?7n:base+7n,minimum:0n,thresholds:i===2?[2,0,0,0]:[0,1,0,0]};
        s.deposits[n.bucket].push(funding(n).leaf);
        credentials.push(sdk.credential(s.policy,h(10,s.policy,n.holder),role,expiry));
        return n;
      });
      s.roots=s.deposits.map(x=>tree(x).root);s.issuerRoot=tree(credentials).root;
      for(let i=0;i<8;i++){
        const params=sdk.enrollment(s,notes[i],roles[i],expiry,credentials);
        await prove('enroll'+i,'enroll',params);
        s.seats.push({role:roles[i],revision:0,bucket:params.bucket,condition:params.condition,...rights(notes[i])});
      }
      const fresh=sdk.enrollment(s,notes[8],0,expiry,credentials,0);
      await prove('replace','enroll',fresh);
      const auth=sdk.consent(s,notes[0],0,fresh,s.cutoff-1n);
      await prove('consent','consent',auth);
      s.credits.push({bucket:0,output:auth.refund});
      Object.assign(s.seats[0],rights(notes[8]),{revision:1});
      Object.assign(s,{mask:255,answered:0,pass:0,frozen:a[4]});
      const active=[8,1,2,3,4,5,6,7];
      for(const [slot,i] of active.entries())await prove('d0-'+slot,'decision',sdk.decision(s,notes[i],slot));
      s.phase=4;s.outcome=outcome;
      for(const [j,i] of [...active,0].entries())await prove('launch'+j,'redeem',sdk.redeem(s,notes[i],0xabc201+j,expiry,j===8));
      await prove('reclaim','reclaim',sdk.reclaim(s,notes[9],0xabc200,expiry));
      await prove('disclose','disclose',sdk.disclose(s,notes[5],{audience:101n,purpose:102n,challenge:103n,expiry}));
      worker.terminate();
      return proofs;
    },{a:words('d0-0'),outcome:words('launch0')[1]});
    assert.equal(result.length,29);assert.deepEqual(errors,[]);
    const trials=[];
    for(const {name,kind,ms,proof,inputs} of result){
      assert.deepEqual(inputs.map(BigInt),words(name));
      assert.equal(proof.length,fixture(name+'.proof').length);
      writeFileSync(dir+name+'.proof',Buffer.from(proof));
      trials.push({name,kind,ms,bytes:proof.length});
    }
    writeFileSync(dir+'journey.json',JSON.stringify({browser:browser.version(),errors,requests,trials},null,2)+'\n');
    console.log('PASS: 29 fresh browser proofs, all six relations, public fields matched fork inputs');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
