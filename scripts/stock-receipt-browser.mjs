// Browser regression for audit #1 and #24. Uses an isolated in-memory database;
// requests to any other host are blocked.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { makeEnv, client } from '../tests/localD1.js';
import worker from '../worker/index.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const env = makeEnv(), owner = client(env);
const password = crypto.randomUUID();
await owner('auth/setup', { phone: '9000000001', name: 'Audit Owner', password, setupKey: env.SETUP_TOKEN });
env.sql.exec('UPDATE users SET must_reset_password=0');
const fixture = structuredClone(SEED_FACTORY_DATA);
const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const tomorrow = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
fixture.purchaseOrders[0].date = tomorrow;
env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(JSON.stringify(fixture));

const executablePath = process.env.CHROME_PATH || ['/usr/bin/chromium', '/usr/bin/google-chrome'].find(existsSync);
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chrome' }), args: ['--no-sandbox'], headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const failures = [];
  page.on('pageerror', (e) => failures.push(e.message));
  let cookie = '';
  await page.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== 'https://local.example') return route.abort();
    if (url.pathname.startsWith('/api/')) {
      const res = await worker.fetch(new Request(url, {
        method: req.method(), headers: { cookie, 'Content-Type': 'application/json' }, body: req.postData(),
      }), env);
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      return route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
    }
    return route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) });
  });
  const main = page.locator('main').last();
  const waitSettled = async () => {
    await page.waitForTimeout(500);
    await page.locator('[inert]').waitFor({ state: 'detached' });
  };
  const state = async () => (await owner('factory/state')).state;
  await page.goto('https://local.example/?app');
  await page.locator('input').first().fill('9000000001');
  await page.locator('input[type=password]').first().fill(password);
  await page.locator('form button[type=submit],form button:not([type])').first().click();
  await page.getByText('Factory briefing', { exact: false }).first().waitFor();
  await page.locator('aside button').filter({ hasText: 'Godown Stock' }).first().click();
  const product = fixture.finishedProducts[0];
  const input = main.getByLabel('Rate Per Sq Ft').first();
  await input.waitFor();
  const oldRate = Number(await input.inputValue());
  assert.equal(oldRate, product.ratePerSqFt);
  const savedRate = async () => (await state()).finishedProducts.find((p) => p.id === product.id).ratePerSqFt;
  const editor = input.locator('..');
  await input.fill('');
  await waitSettled();
  assert.equal(await savedRate(), oldRate, 'clearing the rate field must not save ₹0');
  await input.fill('0');
  await editor.getByRole('button', { name: /^Save rate/ }).click();
  await waitSettled();
  assert.equal(await savedRate(), oldRate, 'zero must not be committed');
  await input.fill('123.45');
  await waitSettled();
  assert.equal(await savedRate(), oldRate, 'a valid draft must not save automatically either');
  await editor.getByRole('button', { name: /^Save rate/ }).click();
  await waitSettled();
  assert.equal(await savedRate(), 123.45);
  await input.fill('111');
  await editor.getByRole('button', { name: /^Cancel rate/ }).click();
  assert.equal(await input.inputValue(), '123.45');
  assert.equal(await savedRate(), 123.45);

  await page.locator('aside button').filter({ hasText: 'Purchase & Press' }).first().click();
  await main.getByRole('button', { name: 'Purchase & Suppliers' }).click();
  const before = (await state()).purchaseBills.length;
  await main.getByRole('button', { name: 'Receive / Reject' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Receipt date').waitFor();
  assert.equal(await dialog.getByLabel('Receipt date').inputValue(), today);
  await dialog.getByText(/Receipt date is before/).waitFor();
  await dialog.getByRole('button', { name: 'Save GRN Bill' }).click();
  await waitSettled();
  assert.equal((await state()).purchaseBills.length, before, 'early receipt without reason must not post');
  await dialog.getByLabel('Reason for early receipt').fill('Order entered after the verified delivery');
  await dialog.getByLabel('Qty', { exact: true }).fill('1');
  await dialog.getByRole('button', { name: 'Save GRN Bill' }).click();
  await dialog.waitFor({ state: 'detached' });
  await waitSettled();
  const saved = (await state()).purchaseBills[0];
  assert.equal(saved.earlyReceiptReason, 'Order entered after the verified delivery');
  assert.equal(saved.date, today);
  assert.equal((await state()).purchaseBills.length, before + 1);
  assert.deepEqual(failures, []);
  console.log('PASS: blank and zero rate do not save; rate requires explicit confirmation; cancellation preserves rate; early PO receipt requires and stores a reason');
} finally {
  await browser.close();
  env.sql.close();
}
