// Synthetic closed Testnet round. The relay and receipt are simulated; no broadcast.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),assert=require('node:assert/strict');
(async()=>{
 const age=await import('age-encryption'),{backupNote}=await import('../packages/sdk/src/notes.js');
 const {verifyTypedData}=await import('ethers'),{relayDomain,relayTypes,relayMessage,roundInterface}=await import('../packages/sdk/src/relay.js');
 const dir=path.join(os.homedir(),'.local/state/convene-97'),decryptor=new age.Decrypter();decryptor.addIdentity(fs.readFileSync(path.join(dir,'local.identity'),'utf8'));
 const raw=JSON.parse(await decryptor.decrypt(fs.readFileSync(path.join(dir,'cancellation-note.age')),'text'));
 for(const key of ['policy','secret','blind','owner_key','terminal','salt','holder','refund_key','minimum'])raw[key]=BigInt(raw[key]);
 const backup=await backupNote(raw,'synthetic relay browser passphrase'),manifest=fs.readFileSync('evidence/deployments/testnet-cancellation-manifest.json');
 const address='0x1D3e74FB0E098070270B5a975F80Cce0e5AEd9BE',fakeTx='0x'+'33'.repeat(32),root=path.resolve('dist'),errors=[],methods=[];
 let requests=0,requestId,firstBody;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  await ctx.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin==='https://relay.convene.test'){
    const headers={'access-control-allow-origin':'https://convene.test','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type','content-type':'application/json'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(req.method()==='POST'&&url.pathname==='/v1/relay'){
     requests++;const body=JSON.parse(req.postData());assert.deepEqual(Object.keys(body).sort(),['data','expires','id','launcher','signature','signer']);
     assert.equal(verifyTypedData(relayDomain(body.launcher),relayTypes,relayMessage(body),body.signature),body.signer);
     const parsed=roundInterface.parseTransaction({data:body.data});assert.equal(parsed.name,'reclaim');assert.equal(parsed.args[0].inputs[6],BigInt(address));
     const serialized=JSON.stringify(body).toLowerCase();for(const key of ['secret','blind','owner_key','terminal','holder','refund_key','salt'])assert(!serialized.includes(raw[key].toString(16).padStart(64,'0')));
     if(requestId){assert.equal(body.id,requestId);assert.equal(JSON.stringify(body),firstBody);}else firstBody=JSON.stringify(body);requestId=body.id;return route.fulfill({status:202,headers,body:JSON.stringify({status:202,id:body.id,tx:fakeTx,state:requests===1?'unknown':'pending'})});
    }
    if(req.method()==='POST'&&url.pathname==='/v1/status'&&JSON.parse(req.postData()).id===requestId)return route.fulfill({status:200,headers,body:JSON.stringify({status:200,tx:fakeTx,state:'confirmed'})});
    errors.push('unexpected relay request');return route.abort();
   }
   const file=path.resolve(root,'.'+url.pathname);
   if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!fs.existsSync(file)){errors.push('unexpected request');return route.abort();}
   return route.fulfill({path:file});
  });
  const page=await ctx.newPage();page.on('pageerror',()=>errors.push('page error'));
  await page.exposeFunction('testnetRpc',async request=>{
   const method=request.method;methods.push(method);
   if(method==='eth_requestAccounts'||method==='eth_accounts')return [address];
   if(method==='eth_getTransactionReceipt')return null; // intentionally no receipt for the simulated hash
   if(method==='eth_sendTransaction'||method==='eth_signTransaction')throw Error('Broadcast disabled');
   if(!['eth_chainId','eth_blockNumber','eth_getBlockByNumber','eth_getCode','eth_getStorageAt','eth_call','eth_estimateGas'].includes(method))throw Error('Method disabled');
   const result=JSON.parse(execFileSync('curl',['-fsS','--max-time','20','-H','Content-Type: application/json','--data-binary','@-','https://bsc-testnet-rpc.publicnode.com'],{input:JSON.stringify({jsonrpc:'2.0',id:1,method,params:request.params??[]})}));
   if(result.error){const e=new Error('RPC rejected');e.code=result.error.code;e.data=result.error.data;throw e;}return result.result;
  });
  await page.addInitScript(()=>{window.ethereum={request:request=>window.testnetRpc(request),on:()=>{},removeListener:()=>{}};});
  await page.goto('https://convene.test/recovery.html');await page.selectOption('#kind','unused');await page.selectOption('#delivery','relay');await page.fill('#relay-url','https://relay.convene.test');
  await page.locator('#manifest').setInputFiles({name:'manifest.json',mimeType:'application/json',buffer:manifest});await page.locator('#note').setInputFiles({name:'note.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await page.fill('#passphrase','synthetic relay browser passphrase');await page.fill('#recipient',address);await page.click('#prepare');
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Proof verified locally'),null,{timeout:120000});
  await page.click('#send');assert.equal(requests,0);assert.equal(await page.locator('#send').isEnabled(),true);
  await page.check('#relay-ack');await page.click('#send');await page.waitForFunction(()=>document.querySelector('#relay-status').textContent.includes('Relay accepted'),null,{timeout:30000});
  assert.equal(requests,1);assert.equal(await page.locator('#relay-retry').isVisible(),true);await page.click('#relay-retry');await page.waitForFunction(()=>document.querySelector('#relay-retry').hidden===true,null,{timeout:30000});assert.equal(requests,2);await page.click('#relay-check');await page.waitForFunction(()=>document.querySelector('#relay-status').textContent.includes('No depth-confirmed receipt yet'),null,{timeout:30000});
  assert.match(await page.locator('#relay-status').innerText(),/Relay report: confirmed/);assert(!methods.includes('eth_sendTransaction'));assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  fs.writeFileSync('evidence/deployments/relay-browser-simulated.json',JSON.stringify({chainId:97,launcher:'0x5DCe82093e7a7F2AD4E0fc2818d12fD68B5eb6d4',browser:browser.version(),relay:'simulated',receipt:'simulated absent',localProofVerified:true,publicCalldataOnly:true,explicitDisclosureRequired:true,falseRelayConfirmationRejected:true,ambiguousRequestRetriedExactly:true,broadcast:false,errors},null,2)+'\n');
  console.log('PASS: synthetic browser proof sent only to simulated relay; false confirmation was not trusted');await ctx.close();
 }finally{await browser.close();}
})().catch(()=>{console.error('Simulated relay browser test failed');process.exitCode=1;});
