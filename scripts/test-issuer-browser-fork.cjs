// Synthetic browser end-to-end test on a local BSC Testnet fork. No public writes.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
(async()=>{
 const {JsonRpcProvider,JsonRpcSigner,Contract,keccak256,toBeHex,parseEther,getAddress}=await import('ethers');
 const {PORTAL,policyData,policyDomain}=await import('../packages/sdk/src/protocol.js');
 const {issuerSnapshot}=await import('../packages/sdk/src/issuer.js');
 const abi=JSON.parse(fs.readFileSync('contracts/Convene.abi.json','utf8'));
 const source=process.env.CONVENE_TESTNET_RPC||'http://127.0.0.1:18549',anvilBin=process.env.ANVIL_BIN||'/workspace/convene-tools/foundry-v1.11.0/bin/anvil',port=Number(process.env.CONVENE_ANVIL_PORT||18550);
 const upstream=new JsonRpcProvider(source,97,{staticNetwork:true,cacheTimeout:-1});if(await upstream.send('eth_chainId',[])!=='0x61')throw Error('Wrong fork source');upstream.destroy();
 await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(port,'127.0.0.1',()=>s.close(resolve));});
 const anvil=spawn(anvilBin,['--fork-url',source,'--chain-id','97','--host','127.0.0.1','--port',String(port),'--silent'],{stdio:'ignore'}),p=new JsonRpcProvider('http://127.0.0.1:'+port,97,{staticNetwork:true,cacheTimeout:-1}),root=path.resolve('dist');
 let browser;
 try{
  let ready=false;for(let i=0;i<100;i++){if(anvil.exitCode!==null)throw Error('Fork process exited');try{if(await p.send('eth_chainId',[])==='0x61'){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,250));}if(!ready)throw Error('Fork not ready');
  const sender=getAddress('0x000000000000000000000000000000000000A123');
  await p.send('anvil_impersonateAccount',[sender]);await p.send('anvil_setBalance',[sender,toBeHex(parseEther('10'))]);
  const signer=new JsonRpcSigner(p,sender),deployed=JSON.parse(fs.readFileSync('evidence/deployments/testnet-configuration.json')),pins=JSON.parse(fs.readFileSync('evidence/deployments/testnet-cancellation-manifest.json'));
  const block=await p.getBlock('latest'),unit=10n**15n,c={name:'Synthetic Issuer UI',symbol:'CVI',meta:'ipfs://synthetic',salt:'0x'+(0x16ce92b).toString(16).padStart(64,'0'),issuer:sender,legacy:'0x0000000000000000000000000000000000000000',trustee:'0x0000000000000000000000000000000000000000',unit,legacyUnit:0n,allocation:1000n*10n**18n,conversion:0n,floor:3n*unit,enrollment:BigInt(block.timestamp)+600n,cutoff:BigInt(block.timestamp)+1200n,window:60,minima:[1,1,0,0],batch:3,authority:'0x'+'00'.repeat(32)};
  const portal=new Contract(PORTAL,['function newLauncher(address,bytes) payable returns(address)','function getLauncher(address) view returns(address)'],signer),data=policyData(c),launcher=getAddress(await portal.newLauncher.staticCall(deployed.factory,data));
  const create=await portal.newLauncher(deployed.factory,data);await create.wait();if(getAddress(await portal.getLauncher(launcher))!==getAddress(deployed.factory))throw Error('Fork registration failed');
  await p.send('anvil_mine',['0xc']);
  pins.launcher=launcher;pins.policy=String(policyDomain(launcher,c,sender));pins.runtime[launcher]=keccak256(await p.getCode(launcher));
  const entries=[{issuance:'42',role:0,expires:String(Math.floor(Date.parse('2099-01-01T12:00')/1000))},{issuance:'43',role:1,expires:String(Math.floor(Date.parse('2099-01-01T12:00')/1000))}],expected=issuerSnapshot(BigInt(pins.policy),c.cutoff,entries);
  const errors=[],methods=[],sent=[];
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
  const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true,recordVideo:{dir:'evidence/video',size:{width:390,height:844}}});
  await ctx.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!fs.existsSync(file)){errors.push('unexpected request');return route.abort();}return route.fulfill({path:file});});
  const page=await ctx.newPage();page.on('pageerror',()=>errors.push('page error'));
  await page.exposeFunction('forkRpc',async request=>{
   const method=request.method;methods.push(method);
   if(method==='eth_requestAccounts'||method==='eth_accounts')return [sender];
   if(method==='eth_sendTransaction'){
    const tx=request.params?.[0],iface=new (await import('ethers')).Interface(abi);
    if(await p.send('eth_chainId',[])!=='0x61'||getAddress(tx.from)!==sender||getAddress(tx.to)!==launcher||iface.parseTransaction({data:tx.data}).name!=='publishRoot'||BigInt(tx.value||0)!==0n)throw Error('Unexpected fork transaction');
    const hash=await p.send(method,[tx]);sent.push(hash);await p.send('anvil_mine',['0xc']);return hash;
   }
   if(!['eth_chainId','eth_blockNumber','eth_getBlockByNumber','eth_getCode','eth_getStorageAt','eth_call','eth_estimateGas','eth_gasPrice','eth_maxPriorityFeePerGas','eth_getTransactionCount','eth_getTransactionReceipt','eth_getTransactionByHash'].includes(method))throw Error('RPC method disabled');
   return p.send(method,request.params??[]);
  });
  await page.addInitScript(()=>{window.ethereum={request:request=>window.forkRpc(request),on:()=>{},removeListener:()=>{}};});
  await page.goto('https://convene.test/credential.html');
  for(const entry of entries){await page.fill('#entry-commitment',entry.issuance);await page.selectOption('#entry-role',String(entry.role));await page.fill('#entry-expiry','2099-01-01T12:00');await page.locator('#entry-form button').click();}
  assert.match(await page.locator('#entry-status').innerText(),/2 of 16/);
  await page.locator('#issuer-manifest').setInputFiles({name:'synthetic-manifest.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(pins))});
  await page.click('#prepare');await page.waitForFunction(()=>/Snapshot prepared|Could not prepare/.test(document.querySelector('#issuer-status').textContent),null,{timeout:120000});assert.match(await page.locator('#issuer-status').innerText(),/Snapshot prepared/);
  const downloaded=page.waitForEvent('download');await page.click('#download');const list=JSON.parse(fs.readFileSync(await (await downloaded).path(),'utf8'));
  assert.deepEqual(list,expected.leaves.map(String));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('#issuer-details dd').evaluateAll(items=>items.some(item=>item.scrollWidth>item.clientWidth+1)),false);
  await page.click('#publish');
  await page.waitForFunction(()=>/Confirmed at the requested depth|not confirmed/.test(document.querySelector('#issuer-status').textContent),null,{timeout:120000});assert.match(await page.locator('#issuer-status').innerText(),/Confirmed at the requested depth/);
  assert.equal(sent.length,1);const round=new Contract(launcher,abi,p);assert.equal(await round.issuerRoot(),expected.root);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  const video=page.video();await page.close();await ctx.close();await video.saveAs('evidence/video/issuer-fork.webm');await video.delete();
  fs.writeFileSync('evidence/deployments/issuer-browser-fork.json',JSON.stringify({chainId:97,environment:'isolated local fork of BSC Testnet',forkBlock:block.number,forkBlockHash:block.hash,syntheticActors:true,sameHost:true,rootMatchesCanonicalSdk:true,downloadedCompleteSnapshot:true,populatedMobileDetailsNotClipped:true,publicNetworkBroadcast:false,setupRegistrationTransactions:1,browserPublicationTransactions:sent.length,errors},null,2)+'\n');
  console.log('PASS: issuer built and published a synthetic credential root on a local Testnet fork');
 }finally{if(browser)await browser.close();p.destroy();anvil.kill('SIGTERM');}
})().catch(()=>{console.error('Synthetic fork issuer browser test failed');process.exitCode=1;});
