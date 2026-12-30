const {chromium}=require('playwright'),esbuild=require('esbuild'),assert=require('node:assert/strict');
(async()=>{
 const compiled=await esbuild.build({stdin:{contents:"import {saveDisclosureRequest,consumeDisclosureRequest} from './apps/client/disclosure-store.js'; Object.assign(window,{saveDisclosureRequest,consumeDisclosureRequest});",resolveDir:process.cwd(),sourcefile:'test-entry.js'},bundle:true,format:'iife',write:false,target:'es2023'});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true});
 try{const context=await browser.newContext();await context.route('https://convene.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local test</title>'}));
  const a=await context.newPage(),b=await context.newPage();for(const p of [a,b]){await p.goto('https://convene.test/');await p.addScriptTag({content:compiled.outputFiles[0].text});}
  const request={version:1,chainId:97,launcher:'0x0000000000000000000000000000000000000001',audience:'0x0000000000000000000000000000000000000002',purpose:'Verify eligibility',challenge:'0x'+'01'.repeat(32),expiry:'200'};
  await a.evaluate(r=>window.saveDisclosureRequest(r),request);
  const mismatch=await a.evaluate(async r=>{try{await window.consumeDisclosureRequest({...r,purpose:'Other'},150);return false}catch{return true}},request);assert(mismatch);
  const attempts=await Promise.all([a,b].map(p=>p.evaluate(async r=>{try{await window.consumeDisclosureRequest(r,150);return true}catch{return false}},request)));
  assert.deepEqual(attempts.sort(),[false,true]);
  await a.reload();await a.addScriptTag({content:compiled.outputFiles[0].text});
  assert(await a.evaluate(async r=>{try{await window.consumeDisclosureRequest(r,150);return false}catch{return true}},request));
  await context.close();console.log('PASS: mismatch rejected and one of two concurrent browser consumers accepted; replay rejected after reload');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1});
