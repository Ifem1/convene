// Clean browser contexts against the public research preview. No wallet or transaction.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{const proxy=process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY}:undefined,browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,...(proxy?{proxy}:{})}),results=[];
 try{for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
  const context=await browser.newContext({viewport}),page=await context.newPage(),errors=[];page.on('pageerror',()=>errors.push('page error'));
  await page.goto('https://convene-research-preview.vercel.app/',{waitUntil:'networkidle',timeout:45000});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('#ready-seats .comparison-seat').count(),8);
  await page.locator('#comparison-next').click();assert.equal(await page.locator('#missing-count').textContent(),'6 active');await page.locator('#comparison-next').click();assert.equal(await page.locator('#missing-count').textContent(),'0 active');await page.locator('#comparison-reset').click();assert.equal(await page.locator('#missing-count').textContent(),'8 active');
  await page.goto('https://convene-research-preview.vercel.app/evidence.html',{waitUntil:'networkidle',timeout:45000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.match(await page.locator('main').innerText(),/No successful public Testnet token launch/);await page.goto('https://convene-research-preview.vercel.app/create.html',{waitUntil:'networkidle',timeout:45000});assert.equal(await page.locator('.journey-guide a').count(),3);await page.locator('.journey-guide a').first().click();assert.equal(new URL(page.url()).pathname,'/deposit.html');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  results.push({viewport,comparisonAndReplay:true,evidenceLabel:true,guidedNavigation:true,noOverflow:true});await context.close();
 }
 fs.writeFileSync('evidence/deployments/preview-browser-release.json',JSON.stringify({origin:'https://convene-research-preview.vercel.app/',browser:browser.version(),cleanContexts:true,syntheticOnly:true,broadcast:false,results},null,2)+'\n');console.log('PASS: deployed preview in clean desktop and mobile browser contexts');
 }finally{await browser.close();}
})().catch(()=>{console.error('Deployed preview browser check failed');process.exitCode=1});
