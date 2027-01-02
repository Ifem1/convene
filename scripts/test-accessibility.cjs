// Automated synthetic checks only; not a substitute for independent users or WCAG audit.
const {chromium}=require('playwright'),{writeFileSync,existsSync}=require('node:fs'),path=require('node:path');
const root=path.resolve('dist'),pages=['index.html','evidence.html','studio.html','create.html','deposit.html','credential.html','replace.html','recovery.html','verify-disclosure.html','manage.html'].map(name=>({name,state:'default'})).concat([{name:'create.html',state:'legacy'},{name:'credential.html',state:'entry'},{name:'credential.html',state:'file'},{name:'replace.html',state:'relay'},{name:'recovery.html',state:'relay'},{name:'recovery.html',state:'disclosure'},{name:'recovery.html',state:'decision'}]);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true}),results={browser:browser.version(),scope:'synthetic default and selected expanded states; no assistive technology, contrast or independent-user study',checks:[],errors:[]};
 try{for(const viewport of [{width:320,height:800},{width:390,height:844},{width:1440,height:900}]){
  const context=await browser.newContext({viewport});
  await context.route('**/*',route=>{const req=route.request(),url=new URL(req.url()),file=path.resolve(root,'.'+url.pathname);if(url.origin!=='https://convene.test'||url.search||req.method()!=='GET'||!file.startsWith(root+path.sep)||!existsSync(file)){results.errors.push('unexpected request');return route.abort();}return route.fulfill({path:file});});
  const page=await context.newPage();page.on('pageerror',()=>results.errors.push('page error'));
  for(const {name,state} of pages){
   await page.goto('https://convene.test/'+name,{waitUntil:'load'});
   if(state==='legacy')await page.selectOption('#legacy','synthetic');
   if(state==='file')await page.selectOption('#entries-source','file');
   if(state==='entry'){await page.fill('#entry-commitment',String(2n**253n));await page.fill('#entry-expiry','2099-01-01T12:00');await page.locator('#entry-form button').click();await page.waitForSelector('#entry-list li');}
   if(state==='relay')await page.selectOption(name==='replace.html'?'#consent-delivery':'#delivery','relay');
   if(state==='disclosure'||state==='decision')await page.selectOption('#kind',state==='disclosure'?'disclose':'decision');
   const result=await page.evaluate(()=>{
    const visible=e=>{const style=getComputedStyle(e);return style.display!=='none'&&style.visibility!=='hidden'&&e.getClientRects().length>0;};
    const all=[...document.querySelectorAll('input:not([type=hidden]),select,textarea,button,a[href],summary')],controls=all.filter(visible);
    const unnamed=controls.filter(e=>{
     const aria=e.getAttribute('aria-label')?.trim(),ids=e.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean)||[];
     const refs=ids.map(id=>document.getElementById(id)?.textContent?.trim()).filter(Boolean).join(' ');
     const labels=e.labels?[...e.labels].map(label=>label.textContent.trim()).join(' '):'';
     const text=(e.textContent||'').trim(),value=e.getAttribute('value')?.trim(),title=e.getAttribute('title')?.trim();
     return !(aria||refs||labels||text||value||title);
    }).map(e=>({tag:e.tagName,id:e.id,type:e.getAttribute('type')}));
    const focusable=controls.filter(e=>!e.matches(':disabled')&&e.tabIndex>=0&&!e.closest('[inert]')).map(e=>({tag:e.tagName,id:e.id,href:e.getAttribute('href'),index:all.indexOf(e)}));
    return {width:innerWidth,documentWidth:document.documentElement.scrollWidth,unnamed,focusable};
   });
   const visited=[];await page.evaluate(()=>{document.activeElement?.blur();document.body.tabIndex=-1;document.body.focus();});
   for(let i=0;i<result.focusable.length*10&&visited.length<result.focusable.length;i++){
    await page.keyboard.press('Tab');
    const focus=await page.evaluate(()=>({tag:document.activeElement?.tagName,id:document.activeElement?.id,href:document.activeElement?.getAttribute('href'),index:[...document.querySelectorAll('input:not([type=hidden]),select,textarea,button,a[href],summary')].indexOf(document.activeElement)}));
    // A native datetime-local widget can use several tab stops on the same input.
    if(JSON.stringify(focus)!==JSON.stringify(visited.at(-1)))visited.push(focus);
   }
   const orderMatches=JSON.stringify(visited)===JSON.stringify(result.focusable);
   results.checks.push({page:name,state,viewport:viewport.width,documentWidth:result.documentWidth,unnamed:result.unnamed,focusable:result.focusable.length,orderMatches});
   if(result.documentWidth>viewport.width||result.unnamed.length||!orderMatches)results.errors.push('check failed: '+name+' '+state+' at '+viewport.width+'px');
  }
  await context.close();
 }
 results.completed=true;writeFileSync('evidence/accessibility-audit.json',JSON.stringify(results,null,2)+'\n');
 if(results.errors.length){console.error(results.errors.join('\n'));process.exitCode=1;}else console.log('PASS: names, keyboard focus order and viewport overflow across '+results.checks.length+' state-and-viewport checks');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
