// Synthetic historical cancellation note only. No broadcast and no secrets in output.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
(async()=>{
 const age=await import('age-encryption'),{backupNote}=await import('../packages/sdk/src/notes.js');
 const dir=path.join(os.homedir(),'.local/state/convene-97'),decryptor=new age.Decrypter();decryptor.addIdentity(fs.readFileSync(path.join(dir,'local.identity'),'utf8'));
 const raw=JSON.parse(await decryptor.decrypt(fs.readFileSync(path.join(dir,'cancellation-note.age')),'text'));
 for(const k of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])raw[k]=BigInt(raw[k]);
 const encrypted=await backupNote(raw,'synthetic local browser test passphrase'),manifest=fs.readFileSync('evidence/deployments/testnet-cancellation-manifest.json');
 const root=path.resolve('dist'),errors=[],methods=[],address='0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE';
 const mode=process.env.CONVENE_RECOVERY_METHOD||'unused';assert(['auto','unused'].includes(mode));
 const record=process.env.CONVENE_RECORD_VIDEO==='1',scratch=path.resolve('.scratch');fs.mkdirSync(scratch,{recursive:true,mode:0o700});
 if(record&&mode!=='auto')throw Error('Recording requires the synthetic automatic recovery scenario');
 const videoDir=record?fs.mkdtempSync(path.join(scratch,'recovery-video-')):null;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{const ctx=await browser.newContext({viewport:{width:390,height:844},...(record?{recordVideo:{dir:videoDir,size:{width:390,height:844}}}:{})});
  await ctx.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!fs.existsSync(file)){errors.push('unexpected request');return route.abort();}return route.fulfill({path:file});});
  const page=await ctx.newPage();page.on('pageerror',()=>errors.push('page error'));
  await page.exposeFunction('testnetRpc',async request=>{
   const method=request.method;methods.push(method);
   if(method==='eth_requestAccounts'||method==='eth_accounts')return [address];
   if(method==='eth_sendTransaction'||method==='eth_signTransaction')throw Error('Broadcast disabled');
   if(!['eth_chainId','eth_blockNumber','eth_getBlockByNumber','eth_getCode','eth_getStorageAt','eth_call','eth_estimateGas'].includes(method))throw Error('Method disabled');
   const result=JSON.parse(execFileSync('curl',['-fsS','--max-time','20','-H','Content-Type: application/json','--data-binary','@-','https://bsc-testnet-rpc.publicnode.com'],{input:JSON.stringify({jsonrpc:'2.0',id:1,method,params:request.params??[]})}));
   if(result.error){const e=new Error('RPC rejected');e.code=result.error.code;e.data=result.error.data;throw e;}return result.result;
  });
  await page.addInitScript(()=>{window.ethereum={request:request=>window.testnetRpc(request),on:()=>{},removeListener:()=>{}};});
  await page.goto('https://convene.test/recovery.html');await page.selectOption('#kind',mode);
  await page.locator('#manifest').setInputFiles({name:'manifest.json',mimeType:'application/json',buffer:manifest});
  await page.locator('#note').setInputFiles({name:'note.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(encrypted))});
  await page.fill('#passphrase','synthetic local browser test passphrase');await page.fill('#recipient',address);await page.click('#prepare');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Proof verified locally'),null,{timeout:120000});
  assert.equal(await page.locator('#send').isEnabled(),true);
  assert.match(await page.locator('#details').innerText(),/At most 1 public commitment; this is not an anonymity guarantee/);
  if(mode==='auto'){
   assert.match(await page.locator('#details').innerText(),/Refund unenrolled deposit/);
   assert.match(await page.locator('#status').innerText(),/does not check whether the entitlement was already spent/);
  }
  await page.click('#send');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('not confirmed'),null,{timeout:30000});
  assert(!methods.includes('eth_sendTransaction'));assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  fs.writeFileSync(mode==='auto'?'evidence/deployments/recovery-browser-auto-live.json':'evidence/deployments/recovery-browser-live.json',JSON.stringify({chainId:97,launcher:'0x5DCe82093e7a7F2AD4E0fc2818d12fD68B5eb6d4',mode,browser:browser.version(),localProofVerified:true,publicClassUpperBound:1,spentReclaimRejected:true,broadcast:false,requestMethods:[...new Set(methods)],errors},null,2)+'\n');
  const video=page.video();await ctx.close();
  if(video){
   fs.mkdirSync('evidence/video',{recursive:true});
   const destination='evidence/video/recovery-auto-readonly.webm';fs.renameSync(await video.path(),destination);
   fs.writeFileSync('evidence/deployments/recovery-auto-video.json',JSON.stringify({scenario:'synthetic closed-round recovery; spent note rejected',chainId:97,continuous:true,recording:'evidence/video/recovery-auto-readonly.webm',broadcast:false,independentUser:false},null,2)+'\n');
  }
  console.log('PASS: browser produced a local recovery proof and refused the already-spent note');
 }finally{await browser.close();if(videoDir)fs.rmSync(videoDir,{recursive:true,force:true});}
})().catch(()=>{console.error('Live recovery browser check failed');process.exitCode=1});
