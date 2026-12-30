// Same-host synthetic note from an already cancelled round. Read-only public
// chain access; no wallet key, note, request or proof is printed or persisted.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
(async()=>{
 const age=await import('age-encryption'),{backupNote}=await import('../packages/sdk/src/notes.js');
 const dir=path.join(os.homedir(),'.local/state/convene-97'),decryptor=new age.Decrypter();decryptor.addIdentity(fs.readFileSync(path.join(dir,'local.identity'),'utf8'));
 const note=JSON.parse(await decryptor.decrypt(fs.readFileSync(path.join(dir,'replacement-abort-note-3.age')),'text'));
 for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])note[key]=BigInt(note[key]);
 const password='synthetic browser-only test passphrase',backup=await backupNote(note,password),old=JSON.parse(fs.readFileSync('evidence/deployments/testnet-cancellation-manifest.json'));
 const round=JSON.parse(fs.readFileSync('evidence/deployments/testnet-replacement-abort.json')),cloneHash=old.runtime[old.launcher];
 const manifest={...old,launcher:round.launcher,policy:round.policy,runtime:{...old.runtime,[round.launcher]:cloneHash}};
 const root=path.resolve('dist'),address='0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE',errors=[],methods=[];
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{const ctx=await browser.newContext({viewport:{width:390,height:844}});
  await ctx.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!fs.existsSync(file)){errors.push('unexpected request');return route.abort();}return route.fulfill({path:file});});
  async function page(){const p=await ctx.newPage();p.on('pageerror',()=>errors.push('page error'));
   await p.exposeFunction('testnetRpc',async request=>{const method=request.method;methods.push(method);if(method==='eth_requestAccounts'||method==='eth_accounts')return [address];
    if(!['eth_chainId','eth_blockNumber','eth_getBlockByNumber','eth_getCode','eth_getStorageAt','eth_call'].includes(method))throw Error('Method disabled');
    const result=JSON.parse(execFileSync('curl',['-q','-fsS','--max-time','20','-H','Content-Type: application/json','--data-binary','@-','https://bsc-testnet-rpc.publicnode.com'],{input:JSON.stringify({jsonrpc:'2.0',id:1,method,params:request.params??[]})}));
    if(result.error)throw Error('RPC rejected');return result.result;});
   await p.addInitScript(()=>{window.ethereum={request:r=>window.testnetRpc(r),on:()=>{},removeListener:()=>{}};});return p;
  }
  const verifier=await page();await verifier.goto('https://convene.test/verify-disclosure.html');await verifier.fill('#request-launcher',round.launcher);await verifier.fill('#request-audience',address);await verifier.fill('#request-purpose','Synthetic disclosure test');
  const reqDownload=verifier.waitForEvent('download');await verifier.locator('#request-form button').click();const request=JSON.parse(fs.readFileSync(await (await reqDownload).path(),'utf8'));
  const participant=await page();await participant.goto('https://convene.test/recovery.html');await participant.selectOption('#kind','disclose');
  await participant.locator('#manifest').setInputFiles({name:'manifest.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manifest))});
  await participant.locator('#note').setInputFiles({name:'note.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await participant.locator('#disclosure-request').setInputFiles({name:'request.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(request))});
  await participant.waitForFunction(()=>document.querySelector('#status').textContent.includes('Request loaded'));await participant.fill('#passphrase',password);await participant.click('#prepare');
  await participant.waitForFunction(()=>document.querySelector('#status').textContent.includes('Non-spending proof verified locally'),null,{timeout:120000});
  const proofDownload=participant.waitForEvent('download');await participant.click('#download-proof');const proof=fs.readFileSync(await (await proofDownload).path());
  await verifier.locator('#manifest').setInputFiles({name:'manifest.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manifest))});
  const altered=JSON.parse(proof.toString());altered.proof='0x'+(altered.proof.slice(2,4)==='00'?'01':'00')+altered.proof.slice(4);
  await verifier.locator('#receipt').setInputFiles({name:'invalid-receipt.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))});await verifier.locator('#verify-form button').click();
  await verifier.waitForFunction(()=>document.querySelector('#status').textContent.includes('could not be completed'),null,{timeout:120000});
  await verifier.locator('#receipt').setInputFiles({name:'receipt.json',mimeType:'application/json',buffer:proof});await verifier.locator('#verify-form button').click();
  await verifier.waitForFunction(()=>document.querySelector('#status').textContent.includes('matching request consumed'),null,{timeout:120000});
  await verifier.locator('#verify-form button').click();await verifier.waitForFunction(()=>document.querySelector('#status').textContent.includes('could not be completed'),null,{timeout:120000});
  assert.deepEqual(errors,[]);assert(!methods.some(m=>m.startsWith('eth_send')||m.startsWith('eth_sign')));
  fs.writeFileSync('evidence/deployments/disclosure-request-browser-live.json',JSON.stringify({chainId:97,round:round.launcher,scenario:'already cancelled synthetic same-host round',browser:browser.version(),localProofVerified:true,alteredProofRejectedWithoutConsumption:true,requestConsumedOnce:true,replayRejected:true,independentUsers:false,broadcast:false,methods:[...new Set(methods)]},null,2)+'\n');
  await ctx.close();console.log('PASS: scoped request, local proof, verification and same-browser replay rejection on a closed Testnet round');
 }finally{await browser.close();}
})().catch(()=>{console.error('Disclosure browser journey failed');process.exitCode=1});
