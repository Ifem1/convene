const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../dist');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{
  const results=[],errors=[],requests=new Set();
  const route=async route=>{
   const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);
   if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)){
    errors.push('unexpected request');return route.abort();
   }
   requests.add(url.pathname);
   return route.fulfill({path:file});
  };
  const ctx=await browser.newContext({viewport:{width:1400,height:920},recordVideo:{dir:'evidence/video',size:{width:1400,height:920}}});
  await ctx.route('**/*',route);
  const page=await ctx.newPage();
  page.on('pageerror',()=>errors.push('page'));
  page.on('console',e=>{if(e.type()==='error')errors.push('console')});
  await page.goto('https://convene.test/studio.html');
  await page.waitForSelector('[aria-current]');
  await page.screenshot({path:'evidence/studio.png',fullPage:true});
  await page.getByText('Design terms').click();
  await page.locator('#composer input[name=legacy]').fill('2');
  await page.locator('#composer button').click();
  assert.match(await page.locator('#calculation').innerText(),/Check/);
  await page.locator('#composer input[name=legacy]').fill('3');
  await page.locator('#composer button').click();
  assert.match(await page.locator('#calculation').innerText(),/500000/);
  await page.getByText('Verify proofs').click();
  for(const scenario of ['success','cascade','withheld','worst']){
    await page.selectOption('#trace',scenario);
    await page.click('#check');
    await page.waitForFunction(()=>/passed|incomplete/.test(document.querySelector('#progress-title').textContent),null,{timeout:90000});
    const result=await page.locator('#progress-text').innerText();
    console.log(scenario,result);
    assert.match(result,/verified locally/);results.push({scenario,result});
  }
  const video=page.video();await page.close();await ctx.close();
  await video.saveAs('evidence/video/fork-proof-checks.webm');await video.delete();
  const fresh=async()=>{
    const c=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
    await c.route('**/*',route);const p=await c.newPage();
    await p.goto('https://convene.test/studio.html#participate');
    await p.waitForSelector('[aria-current]');
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    return p;
  };
  const a=await fresh();
  await a.screenshot({path:'evidence/studio-mobile.png',fullPage:true});
  await a.locator('#note input[name=builders]').fill('2');
  await a.focus('#generate');await a.keyboard.press('Enter');
  await a.waitForFunction(()=>document.querySelector('#decision').textContent.includes('verified locally'),null,{timeout:90000});
  assert.match(await a.innerText('#decision'),/Leave/);
  await a.click('#backup summary');await a.fill('#password','synthetic browser test password');
  const download=a.waitForEvent('download');await a.click('#save');
  const content=fs.readFileSync(await (await download).path());
  assert(!content.includes('thresholds'));
  await a.context().close();
  const b=await fresh();await b.click('#backup summary');
  await b.fill('#password','synthetic browser test password');
  await b.setInputFiles('#restore',{name:'note.json',mimeType:'application/json',buffer:content});
  await b.waitForFunction(()=>document.querySelector('#decision').textContent.includes('verified locally'),null,{timeout:90000});
  assert.match(await b.innerText('#decision'),/Leave/);
  assert(await b.evaluate(()=>!localStorage.length && !sessionStorage.length));
  await b.context().close();
  assert.deepEqual(errors,[]);
  fs.writeFileSync('evidence/studio.json',JSON.stringify({browser:browser.version(),requests:[...requests],results,errors,cleanContextRecovery:true},null,2)+'\n');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
