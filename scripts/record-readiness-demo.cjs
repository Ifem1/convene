// One continuous same-host recording of a local synthetic browser session.
// No wallet, proof witness, private note, signed transaction or public write.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path');
(async()=>{const root=path.resolve('dist'),out=path.resolve('.scratch/readiness-demo');fs.mkdirSync(out,{recursive:true,mode:0o700});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{const ctx=await browser.newContext({viewport:{width:1280,height:720},recordVideo:{dir:out,size:{width:1280,height:720}},reducedMotion:'reduce'}),errors=[];
  await ctx.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!fs.existsSync(file)){errors.push('unexpected request');return route.abort();}return route.fulfill({path:file});});
  const p=await ctx.newPage();p.on('pageerror',()=>errors.push('page error'));await p.goto('https://convene.test/index.html');
  const hold=ms=>p.waitForTimeout(ms);
  await hold(18000);await p.locator('#compare').scrollIntoViewIfNeeded();await hold(6000);
  await hold(22000);await p.locator('#comparison-next').click();await hold(22000);
  await p.locator('#comparison-next').click();await hold(22000);
  await p.goto('https://convene.test/evidence.html#public-testnet');await hold(22000);
  await p.locator('#fork').scrollIntoViewIfNeeded();await hold(22000);
  await p.locator('#browser').scrollIntoViewIfNeeded();await hold(22000);
  if(errors.length)throw Error('Unexpected browser request or error');const v=p.video();await ctx.close();
  fs.copyFileSync(await v.path(),path.join(out,'readiness-continuous.webm'));console.log('PASS: continuous local synthetic recording captured; no public transaction');
 }finally{await browser.close();}
})().catch(()=>{console.error('Synthetic recording failed');process.exitCode=1});
