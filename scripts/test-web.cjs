// Requires an independently installed Playwright and Chromium; never uses real data.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const evidence = path.join(root, 'evidence');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: path.join(evidence, 'video'), size: { width: 1440, height: 900 } } });
    try {
      // Route all resources to the build in memory; no public server or credentials.
      await context.route('https://convene.test/**', async route => {
        const name = new URL(route.request().url()).pathname.replace(/^\//, '') || 'index.html';
        const file = path.resolve(dist, name);
        if (!file.startsWith(dist + path.sep) || !fs.existsSync(file)) return route.abort();
        return route.fulfill({ path: file });
      });
      const page = await context.newPage();
      const errors = [], unexpectedRequests = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => { if (!request.url().startsWith('https://convene.test/')) unexpectedRequests.push(request.url()); });
      await page.goto('https://convene.test/index.html');
      await page.waitForTimeout(600);
      assert.match(await page.title(), /Convene/);
      assert.equal(await page.locator('#result-title').innerText(), '4 of 4 seats remain');
      await page.screenshot({ path: path.join(evidence, 'preview-desktop.png'), fullPage: true });
      await page.locator('a[href="#lab"]').first().click();
      await page.waitForTimeout(700);
      await page.locator('.switch').click();
      await page.waitForTimeout(900);
      assert.equal(await page.locator('#result-title').innerText(), 'No seats remain');
      assert.match(await page.locator('#result-detail').innerText(), /2 removal passes/);
      await page.locator('.switch').click();
      await page.waitForTimeout(700);
      assert.equal(await page.locator('#result-title').innerText(), '4 of 4 seats remain');
      await page.locator('#second-lp').focus();
      await page.keyboard.press('Space');
      assert.equal(await page.locator('#result-title').innerText(), 'No seats remain');
      await page.keyboard.press('Space');
      assert.equal(await page.locator('#result-title').innerText(), '4 of 4 seats remain');
      await page.goto('https://convene.test/index.html#privacy');
      await page.waitForTimeout(700);
      assert.deepEqual(errors, []);
      assert.deepEqual(unexpectedRequests, []);
      const video = page.video();
      await page.close();
      const videoPath = await video.path();
      const mobile = await context.newPage();
      await mobile.setViewportSize({ width: 390, height: 844 });
      await mobile.goto('https://convene.test/index.html');
      await mobile.screenshot({ path: path.join(evidence, 'preview-mobile.png'), fullPage: true });
      assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'mobile horizontal overflow');
      await mobile.locator('.switch').click();
      assert.equal(await mobile.locator('#result-title').innerText(), 'No seats remain');
      await mobile.close();
      console.log(JSON.stringify({ desktop: 'pass', mobile: 'pass', unexpectedRequests, video: path.relative(root, videoPath) }));
    } finally { await context.close(); }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
