// Optional cross-runtime test. Requires independently installed Playwright and Chromium.
// Only synthetic input is sent between this test's browser and Node processes.
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'packages/sdk/src/note-backup.js');
(async () => {
  const nodeModule = await import(pathToFileURL(source).href);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true });
  try {
    const context = await browser.newContext();
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (url === 'https://convene.test/') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Local synthetic test</title>' });
      if (url === 'https://convene.test/note-backup.js') return route.fulfill({ path: source, contentType: 'text/javascript' });
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto('https://convene.test/');
    const pass = 'synthetic browser backup passphrase';
    const browserEnvelope = await page.evaluate(async password => {
      const lib = await import('/note-backup.js');
      return lib.encryptBackup(new TextEncoder().encode('synthetic browser to node'), password);
    }, pass);
    const decoded = new TextDecoder().decode(await nodeModule.decryptBackup(browserEnvelope, pass));
    assert.equal(decoded, 'synthetic browser to node');
    const nodeEnvelope = await nodeModule.encryptBackup(new TextEncoder().encode('synthetic node to browser'), pass);
    const browserDecoded = await page.evaluate(async ({ envelope, password }) => {
      const lib = await import('/note-backup.js');
      return new TextDecoder().decode(await lib.decryptBackup(envelope, password));
    }, { envelope: nodeEnvelope, password: pass });
    assert.equal(browserDecoded, 'synthetic node to browser');
    console.log('Browser/Node backup interoperability: passed (synthetic data)');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
