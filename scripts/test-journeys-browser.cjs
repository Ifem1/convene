// Synthetic navigation only: no wallet, participant note or transaction.
const {chromium}=require('playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{const root=path.resolve('dist'),browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true}),results=[];
 const routes=[['create.html','deposit.html'],['deposit.html','credential.html'],['credential.html','recovery.html'],['manage.html','recovery.html'],['replace.html','recovery.html'],['recovery.html','manage.html']];
 try{for(const viewport of [{width:390,height:844},{width:1440,height:900}]){const context=await browser.newContext({viewport}),errors=[];
  await context.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!fs.existsSync(file)){errors.push('unexpected request');return route.abort();}return route.fulfill({path:file});});
  const page=await context.newPage();page.on('pageerror',()=>errors.push('page error'));
  for(const [source,target] of routes){await page.goto('https://convene.test/'+source);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);const guide=page.locator('.journey-guide');assert.equal(await guide.count(),1);assert.equal(await guide.locator('a').count(),3);await guide.locator('a').first().click();assert.equal(new URL(page.url()).pathname,'/'+target);}
  assert.deepEqual(errors,[]);results.push({viewport,routes:routes.length,noUnexpectedRequests:true});await context.close();}
  fs.writeFileSync('evidence/journey-navigation-browser.json',JSON.stringify({scope:'synthetic navigation; no wallet or transaction',browser:browser.version(),independentHumanTest:false,results},null,2)+'\n');console.log('PASS: six guided routes on mobile and desktop; no unexpected requests');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1});
