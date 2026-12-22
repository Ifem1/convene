const {chromium}=require('playwright');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
(async()=>{
 const root=path.resolve('dist'),browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 const seen=[],errors=[];try{
  const ctx=await browser.newContext({viewport:{width:390,height:844}});
  await ctx.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);
   if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)){errors.push('unexpected request');return route.abort();}
   seen.push(url.pathname);if(!fs.existsSync(file)){errors.push('missing asset');return route.abort();}return route.fulfill({path:file});});
  const page=await ctx.newPage();page.on('pageerror',()=>errors.push('page error'));
  await page.goto('https://convene.test/studio.html');assert(await page.locator('#round').isVisible());
  await page.getByText('Direct actions').click();assert.match(await page.title(),/recovery/i);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await page.locator('#send').isDisabled(),true);
  assert.equal(await page.getByText(/displayed class count is only an upper bound/).isVisible(),true);
  assert.equal(await page.locator('#relay-settings').isHidden(),true);
  await page.selectOption('#delivery','relay');assert.equal(await page.locator('#relay-settings').isVisible(),true);
  await page.fill('#relay-url','https://relay.example');await page.check('#relay-ack');await page.fill('#relay-url','https://other.example');
  assert.equal(await page.locator('#relay-ack').isChecked(),false);
  await page.selectOption('#delivery','direct');assert.equal(await page.locator('#relay-settings').isHidden(),true);
  assert.equal(await page.locator('#credential-fields').isVisible(),true);
  await page.selectOption('#kind','decision');assert.equal(await page.locator('#slot-field').isVisible(),true);assert.equal(await page.locator('#recipient-field').isHidden(),true);
  await page.selectOption('#kind','disclose');assert.equal(await page.locator('#disclosure-fields').isVisible(),true);
  await page.selectOption('#kind','unused');assert.equal(await page.locator('#credential-fields').isHidden(),true);
  await page.locator('#manifest').setInputFiles({name:'manifest.json',mimeType:'application/json',buffer:Buffer.from('{"chainId":56}')});
  await page.locator('#note').setInputFiles({name:'note.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await page.fill('#passphrase','synthetic passphrase');await page.fill('#recipient','0x0000000000000000000000000000000000000001');
  await page.locator('#prepare').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('No transaction was sent'));
  assert.equal(await page.locator('#passphrase').inputValue(),'');assert.equal(await page.locator('#send').isDisabled(),true);
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  fs.writeFileSync('evidence/recovery-browser.json',JSON.stringify({browser:browser.version(),seen,errors,wrongChainRejected:true},null,2)+'\n');
  console.log('PASS: mobile recovery route and wrong-chain manifest rejection');await ctx.close();
 }finally{await browser.close();}
})().catch(()=>{console.error('Recovery browser test failed');process.exitCode=1});
