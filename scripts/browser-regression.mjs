import assert from 'node:assert/strict';
// Run after building. All HTTP is intercepted and only the local fixture receives writes.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright-core');

import { makeEnv, client } from '../tests/localD1.js';
import worker from '../worker/index.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

const results = [],
  checks = {};
const secret = crypto.randomUUID();
const env = makeEnv(),
  owner = client(env);
await owner('auth/setup', { phone: '9000000001', name: 'Test', password: secret, setupKey: env.SETUP_TOKEN });
await owner('users', { phone: '9000000002', name: 'Operator', password: secret, role: 'OPERATOR' });
env.sql.exec('UPDATE users SET must_reset_password=0');
const first = structuredClone(SEED_FACTORY_DATA.bills[0]);
const now = new Date(Date.now() + 19800000).toISOString().slice(0, 10);

const previous = new Date(Date.parse(now) - 86400000).toISOString().slice(0, 10);
const daily =
  SEED_FACTORY_DATA.employees.find((e) => e.payType === 'DAILY' && e.name.startsWith('Suresh')) ||
  SEED_FACTORY_DATA.employees.find((e) => e.payType === 'DAILY');
daily.advanceBalance = 0;
SEED_FACTORY_DATA.attendance[daily.id + '__' + previous] = { status: 'P', otHours: 0 };
const copy = {
  ...first,
  partyId: SEED_FACTORY_DATA.parties[0].id,
  billType: 'GST',
  status: 'VOID',
  billNumber: 'TEST-VOID',
  id: 'void-demo',
  paidAmount: 0,
};
const long = {
  ...first,
  billType: 'GST',
  id: 'long',
  billNumber: 'TEST-LONG',
  items: Array.from({ length: 70 }, (_, i) => ({ ...first.items[0], name: 'Piece ' + i })),
};
SEED_FACTORY_DATA.bills.unshift(copy, long);
const inquiryCase = {
  id: 'audit-inquiry-conversion', number: 'INQ-S-995', status: 'NEW', date: previous,
  name: 'Fixture Office Order', phone: SEED_FACTORY_DATA.parties[1].phone, city: 'Test city',
  product: 'Commercial Plywood (MR)', size: '8x4 · 18mm', qty: 4,
};
SEED_FACTORY_DATA.inquiries.unshift(inquiryCase);
env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(JSON.stringify(SEED_FACTORY_DATA));
const executablePath = process.env.PLYFORGE_CHROMIUM || (existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : existsSync(chromium.executablePath()) ? chromium.executablePath() : undefined);
const browser = await chromium.launch(executablePath ? { executablePath, headless: true, args: ['--no-sandbox'] } : { channel: 'chrome', headless: true });
try {
  for (const phone of ['9000000002', '9000000001']) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
    page.setDefaultTimeout(12000);
    let errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('401')) errors.push(m.text().slice(0, 130));
    });
    let cookie = '';
    await page.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== 'https://local.example') return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const body = req.postData();
        const res = await worker.fetch(
          new Request(url, { method: req.method(), headers: { cookie, 'Content-Type': 'application/json' }, body }),
          env
        );
        if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
        const text = await res.text();
        if (res.status >= 400 && !url.pathname.endsWith('/me')) errors.push(url.pathname + text);
        return route.fulfill({ status: res.status, contentType: 'application/json', body: text });
      }
      try {
        return await route.fulfill({ path: 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname) });
      } catch {
        return route.abort();
      }
    });
    await page.goto('https://local.example/?app');
    try {
      await page.locator('input').first().fill(phone);
      await page.locator('input[type=password]').first().fill(secret);
      await page.locator('form button[type=submit],form button:not([type])').first().click();
      await page.getByText('Factory briefing', { exact: false }).first().waitFor();
      const tabs = [
        'Purchase & Press',
        'Contractor Jobs',
        'Godown Stock',
        'Sales & Billing',
        'Dispatch & Challan',
        'Payroll & Haziri',
        'Accounts & Studio',
        'Factory CEO',
        'Analytics & Advisor',
        'Overview',
      ];
      const go = async (name) => {
        await page.setViewportSize({ width: 1366, height: 850 });
        await page.locator('aside button').filter({ hasText: name }).first().click();
        await page.waitForTimeout(300);
        await page.getByText('Loading...', { exact: true }).first().waitFor({ state: 'hidden' });
        await page
          .locator('main')
          .last()
          .evaluate((x) => (x.scrollTop = 0));
      };
      let main = page.locator('main').last();
      const wait = async () => {
        await page.waitForTimeout(380);
        await page.locator('[inert]').waitFor({ state: 'detached' });
      };
      const refresh = async () => {
        await page.reload();
        await page.getByText('Factory briefing', { exact: false }).first().waitFor();
      };
      if (phone === '9000000002') {
        for (const name of tabs) {
          await go(name);
          assert.doesNotMatch((await main.innerText()).slice(0, 120), /undefined|went wrong|not defined|failed to load/i);
          if (name === 'Godown Stock') {
            await main.getByText('Add SKU', { exact: false }).first().click();
            await page.getByRole('dialog').getByLabel('Close add stock').click();
            await page.getByRole('dialog').waitFor({ state: 'detached' });
          }
        }
        assert.deepEqual(errors, []);
        console.log('Operator modules and Add Stock close control passed');
        continue;
      }
      for (const name of tabs) {
        await go(name);
        for (const width of [1366, 768, 390, 320]) {
          await page.setViewportSize({ width, height: 844 });
          await page.waitForTimeout(450);
          const data = await page.evaluate(() => {
            const main = document.querySelector('main');
            const els = [...main.querySelectorAll('input,select,textarea,button,summary,a')].filter(
              (x) => x.getClientRects().length && x.getBoundingClientRect().width > 0
            );
            const cut = els.filter((el) => {
              let x = el.getBoundingClientRect();
              for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
                const s = getComputedStyle(p);
                if (['auto', 'scroll'].includes(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return false;
                if (s.position === 'fixed' && s.transform !== 'none') return false;
              }
              return x.right > innerWidth + 2 || x.left < -2;
            });
            const tag = (x) =>
              (x.innerText || x.getAttribute('aria-label') || x.title || x.placeholder || x.name || x.value || x.tagName)
                .trim()
                .slice(0, 45);
            const unlabeled = els.filter(
              (x) =>
                (!x.labels?.length &&
                  !x.getAttribute('aria-label') &&
                  !x.getAttribute('aria-labelledby') &&
                  !x.title &&
                  !x.innerText &&
                  x.tagName !== 'SELECT') ||
                (x.tagName === 'SELECT' && !x.labels?.length && !x.getAttribute('aria-label') && !x.title)
            );
            const small = els.filter((x) => x.getBoundingClientRect().height < 24 || x.getBoundingClientRect().width < 24);
            return {
              overflow: main.scrollWidth - main.clientWidth,
              controls: els.length,
              cut: cut.length,
              examples: cut.slice(0, 5).map(tag),
              small: small.length,
              labels: unlabeled.length,
              exampleLabels: unlabeled.slice(0, 5).map(tag),
              header: document.querySelector('header h1')?.scrollWidth - document.querySelector('header h1')?.clientWidth,
            };
          });
          results.push({ name, width, ...data });
        }
      }

      assert.equal(results.length, 40);
      assert.deepEqual(
        results.filter((x) => x.cut || x.overflow || x.header),
        []
      );
      console.log('Verified 40 viewports');
      await go('Godown Stock');
      const stats = [];
      for (const [width, height] of [
        [1366, 768],
        [1280, 520],
        [768, 1024],
        [390, 844],
        [320, 568],
        [740, 360],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(350);
        const open = main.getByText('Add SKU', { exact: false }).first();
        await open.click();
        const d = page.getByRole('dialog');
        await d.waitFor();
        for (const family of ['Plywood', 'Door']) {
          await d.getByLabel('Product family').selectOption({ label: family });
          for (const scroll of [0, 9999]) {
            const state = await d.evaluate((d, scroll) => {
              const fields = d.querySelector('.stock-fields');
              fields.scrollTop = scroll;
              const elements = ['#stock-title', '[aria-label="Close add stock"]', 'button[type=submit]'].map((s) =>
                d.querySelector(s)
              );
              return {
                visible: elements.every((e) => {
                  const r = e.getBoundingClientRect();
                  return (
                    r.top >= 0 &&
                    r.bottom <= innerHeight &&
                    r.left >= 0 &&
                    r.right <= innerWidth &&
                    e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
                  );
                }),
                extra: fields.scrollWidth - fields.clientWidth,
                scroll: fields.scrollTop,
                top: d.getBoundingClientRect().top,
              };
            }, scroll);
            stats.push({ width, height, family, ...state });
            assert.ok(state.visible && state.extra === 0, JSON.stringify(stats.at(-1)));
          }
        }
        await page.keyboard.press('Escape');
        await d.waitFor({ state: 'detached' });
      }
      assert.equal(stats.length, 24);
      console.log('modal', stats.length);
      await page.setViewportSize({ width: 390, height: 844 });
      await main.getByText('Add SKU', { exact: false }).first().click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Product family').selectOption({ label: 'Door' });
      await dlg.getByPlaceholder('Door type or custom').fill('Flush');
      await dlg.getByPlaceholder('Product Title').fill('Front 08');
      await dlg.getByPlaceholder('Opening Sheets').fill('11');
      await dlg.getByPlaceholder('Rate / Sq.Ft ₹').fill('91.50');
      await dlg.getByText('Save SKU', { exact: true }).click();
      await wait();
      await dlg.waitFor({ state: 'detached' });
      assert.equal((await owner('factory/state')).state.finishedProducts[0].sheetStock, 11);
      console.log('saved stock');

      await refresh();
      for (const b of [copy, long]) {
        await go('Sales & Billing');
        await main.locator('button').filter({ hasText: 'Bills (' }).first().click();
        await main
          .locator('tr')
          .filter({ hasText: b.billNumber })
          .first()
          .getByText(b.status === 'VOID' ? 'Cancelled copy' : 'Print', { exact: true })
          .click();
        const el = page.locator('.print-only-sheet');
        await el.waitFor();
        await page.emulateMedia({ media: 'print' });
        const body = await el.innerText();
        const pdf = await page.pdf({ format: 'A4' });
        checks[b.billNumber] = {
          marked: /VOIDED|CANCELLED|\bVOID\b/.test(body.replace('TEST-VOID', '')),
          title: body.slice(0, 100),
          last: body.includes('Piece 69'),
          pages: (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length,
        };
        if (b.status === 'VOID') {
          assert.match(body, /CANCELLED/);
          await page.emulateMedia({ media: 'screen' });
          await page.getByText('80mm Gate Pass', { exact: false }).first().click();
          await page.emulateMedia({ media: 'print' });
          assert.match(await el.innerText(), /CANCELLED/);
          assert.ok((await page.pdf({ width: '80mm', height: '300mm' })).length > 0);
        }
        await page.emulateMedia({ media: 'screen' });
        await refresh();
      }
      await go('Contractor Jobs');
      await page.setViewportSize({ width: 320, height: 760 });
      await page.getByText('Rejected Goods & Rework Register', { exact: false }).first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(630);
      await go('Purchase & Press');
      const frm = main.locator('form').first();
      checks.press = await frm.locator('input[type=number]').evaluateAll((xs) => xs.map((x) => x.value));
      const initialBatches = (await owner('factory/state')).state.productionBatches.length;
      await frm.locator('input[type=number]').first().fill('100');
      for (const el of (await frm.locator('input[type=number]').all()).slice(1)) await el.fill('0');
      await frm.locator('button[type=submit]').click();
      await wait();
      checks.batchChange = (await owner('factory/state')).state.productionBatches.length - initialBatches;
      await go('Payroll & Haziri');
      for (const when of [now, previous]) {
        const dateField = main.locator('input[type=date]').last();
        await dateField.fill(when);
        await main.getByText('Salary Slips', { exact: true }).first().click();
        const btn = main.getByText('Settle', { exact: true });
        const idx = SEED_FACTORY_DATA.employees.filter((e) => e.active !== false).findIndex((e) => e.id === daily.id);
        if (when === previous) {
          checks.blocked = await btn.nth(idx).isDisabled();
          break;
        }
        await btn.nth(idx).click();
        const form = main.locator('form').filter({ hasText: 'Pay & Print' }).first();
        checks['salary ' + when] = await form.locator('input').evaluateAll((xs) => xs.map((x) => x.value));
        await form.getByText('Pay & Print').click();
        await wait();
        await refresh();
        await go('Payroll & Haziri');
      }

      checks.payouts = (await owner('factory/state')).state.salaryPayouts
        .slice(0, 2)
        .map((r) => [r.empName, r.periodLabel, r.daysWorked, r.grossEarned]);

      assert.equal(checks.batchChange, 0);
      assert.equal(checks.blocked, true);
      assert.equal(checks['TEST-VOID'].marked, true);
      assert.equal(checks['TEST-LONG'].last, true);
      assert.ok(checks['TEST-LONG'].pages >= 2);
      await refresh();
      await go('Sales & Billing');

      // Audit: decline replacing the old draft and prove no stale item/fee/date survives conversion.
      await main.getByLabel('Select product', { exact: true }).selectOption('fp8');
      await main.getByLabel('Sheets', { exact: true }).fill('2');
      await main.getByLabel('Loading ₹', { exact: true }).fill('500');
      await main.getByLabel('Date', { exact: true }).fill(previous);
      await main.getByText('Add Item', { exact: true }).click();
      const openInquiry = async (accept) => {
        await main.getByRole('button', { name: /^Inquiries / }).click();
        let prompt = '';
        page.once('dialog', async (dialog) => {
          prompt = dialog.message();
          if (accept) await dialog.accept(); else await dialog.dismiss();
        });
        await main.locator('div').filter({ hasText: 'Fixture Office Order' }).filter({
          has: page.getByRole('button', { name: 'Convert to Quote', exact: true }),
        }).last().getByRole('button', { name: 'Convert to Quote', exact: true }).click();
        assert.match(prompt, /unsaved draft/);
      };
      await openInquiry(false);
      await main.getByRole('button', { name: '+ Create', exact: true }).click();
      assert.equal(await main.getByLabel('Loading ₹', { exact: true }).inputValue(), '500');
      assert.equal(await main.getByLabel('Date', { exact: true }).inputValue(), previous);
      assert.equal(await main.getByRole('button', { name: 'Remove', exact: true }).count(), 1);
      assert.ok(await main.locator('tbody').filter({ hasText: 'Balaji Heavy Pine Flush Door' }).count() > 0);
      await openInquiry(true);
      assert.equal(await main.getByLabel('Loading ₹', { exact: true }).inputValue(), '0');
      assert.equal(await main.getByLabel('Date', { exact: true }).inputValue(), now);
      assert.equal(await main.getByLabel('Customer', { exact: true }).inputValue(), 'pt2');
      assert.equal(await main.getByLabel('Select product', { exact: true }).inputValue(), 'fp5');
      assert.equal(await main.getByLabel('Sheets', { exact: true }).inputValue(), '4');
      assert.equal(await main.getByRole('button', { name: 'Remove', exact: true }).count(), 0);
      let inquiryState = (await owner('factory/state')).state;
      assert.equal(inquiryState.inquiries.find((i) => i.id === inquiryCase.id).status, 'NEW');
      await main.getByText('Add Item', { exact: true }).click();
      assert.equal(await main.getByLabel('Sheets', { exact: true }).inputValue(), '');
      await main.getByLabel('I have checked the products, dimensions and quantities against this inquiry.').check();
      await main.getByLabel('Date', { exact: true }).fill(previous);
      await main.getByRole('button', { name: 'Save & Print Quotation', exact: true }).click();
      await page.locator('.print-only-sheet').waitFor();
      await page.locator('[inert]').waitFor({ state: 'detached' });
      inquiryState = (await owner('factory/state')).state;
      const savedQuote = inquiryState.quotations.find((q) => q.sourceInquiryId === inquiryCase.id);
      const savedInquiry = inquiryState.inquiries.find((i) => i.id === inquiryCase.id);
      assert.equal(savedInquiry.status, 'QUOTED');
      assert.equal(savedInquiry.quotationId, savedQuote.id);
      assert.equal(savedQuote.partyId, 'pt2');
      assert.equal(savedQuote.loadingCharges, 0);
      assert.equal(savedQuote.date, previous);
      assert.deepEqual(savedQuote.items.map((item) => [item.productId, item.qty]), [['fp5', 4]]);
      await page.getByRole('button', { name: 'Close', exact: true }).click();
      assert.equal(await main.getByLabel('Date', { exact: true }).inputValue(), now);
      await main.getByRole('button', { name: /^Inquiries / }).click();
      assert.ok(await main.getByText(savedQuote.billNumber, { exact: false }).count() > 0);
      checks.inquiryQuote = savedQuote.billNumber;
      console.log('Verified enquiry draft clearing, confirmation, linked quote, and next date reset:', checks.inquiryQuote);
      await refresh();
      await go('Sales & Billing');

      await main.getByLabel('Select product', { exact: true }).first().selectOption(SEED_FACTORY_DATA.finishedProducts[0].id);
      await page.locator('main input[type=number][min="1"]').first().fill('25');
      await main.getByLabel('Loading ₹', { exact: true }).fill('500');
      await main.getByText('Add Item', { exact: false }).first().click();
      await main
        .locator('select')
        .filter({ has: page.locator('option', { hasText: /^Credit$/ }) })
        .first()
        .selectOption({ label: 'Credit' });
      await main.getByText('Save & Print GST Bill', { exact: false }).first().scrollIntoViewIfNeeded();
      let profileWarning = '';
      page.once('dialog', async (dialog) => {
        profileWarning = dialog.message();
        await dialog.accept();
      });
      await main.getByText('Save & Print GST Bill', { exact: false }).first().click();
      assert.match(profileWarning, /Factory profile is incomplete/);
      await page.locator('.print-only-sheet').waitFor();
      await page.locator('[inert]').waitFor({ state: 'detached' });
      const state = (await owner('factory/state')).state;
      const b = state.bills[0];
      checks.creditSale = {
        mode: b.paymentMode,
        paid: b.paidAmount,
        total: b.grandTotal,
        status: b.status,
        receiptCount: state.partyPayments.length - SEED_FACTORY_DATA.partyPayments.length,
      };

      assert.equal(b.status, 'UNPAID');
      assert.equal(b.paidAmount, 0);
      assert.equal(checks.creditSale.receiptCount, 0);
      assert.ok(b.grandTotal > 0);
      assert.deepEqual(errors, []);
      console.log('Verified credit sale, cancelled prints, empty press rejection and payroll lock', checks.creditSale);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  env.sql.close();
}
