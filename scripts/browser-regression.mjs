// Local-only fixture test: npm ci && npm run build && PLYFORGE_CHROMIUM=/path/to/chromium npm run test:browser
// Uses Playwright Core (no browser download). All requests except the synthetic https://local.example origin are blocked.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { makeEnv, client } from '../tests/localD1.js';
import worker from '../worker/index.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLYFORGE_PLAYWRIGHT || 'playwright-core');
const executablePath = process.env.PLYFORGE_CHROMIUM ||
  (existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : chromium.executablePath());
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
const password = 'TestPassword#2026';
const widths = [1366, 390, 320];
const results = [];
const common = ['Home', 'Purchase & Raw', 'Contractors', 'Godown Stock', 'Sales & Bills', 'Accounts & Staff'];
const tabs = [/Drying \/ Sorting/, /2\. Contractors/, /Receive Ready/, /Hisab & Pay/, /Rework & Ledger/];

async function makeFixture() {
  const env = makeEnv();
  const owner = client(env);
  assert.equal((await owner('auth/setup', { phone: '9000000001', name: 'Test Owner', password, setupKey: env.SETUP_TOKEN })).status,201);
  assert.equal((await owner('users', { phone: '9000000002', name: 'Test Operator', password, role: 'OPERATOR' })).status,201);
  env.sql.exec('UPDATE users SET must_reset_password=0');
  const fixture = structuredClone(SEED_FACTORY_DATA);
  // Synthetic void documents exercise table paging without changing quantities or due balances.
  const billTemplate=fixture.bills[0];
  fixture.bills.push(...Array.from({length:56},(_,i)=>({
    ...structuredClone(billTemplate),id:'browser-page-'+i,billNumber:'TEST-PAGE-'+String(i).padStart(3,'0'),status:'VOID',paidAmount:0,
    ...(i===55?{items:Array.from({length:70},(_,line)=>({...structuredClone(billTemplate.items[0]),name:'Browser print piece '+line}))}:{}),
  })));
  env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(JSON.stringify(fixture));
  return { env, owner, fixture };
}

async function openApp({ env }, role) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(9000);
  const errors = [];
  const apiCalls = [];
  let cookie = '';
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== 'https://local.example') return route.abort();
    if (url.pathname.startsWith('/api/')) {
      const entry={path:url.pathname,method:req.method(),query:url.search};
      apiCalls.push(entry);
      const response = await worker.fetch(new Request(url, { method: req.method(), headers: { cookie, 'Content-Type':'application/json' }, body: req.postData() }), env);
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      const body=await response.text();
      Object.assign(entry,{status:response.status,bytes:Buffer.byteLength(body)});
      return route.fulfill({ status: response.status, contentType:'application/json', body });
    }
    const asset = 'dist' + (url.pathname === '/' ? '/index.html' : url.pathname);
    if (!existsSync(asset)) return route.abort();
    return route.fulfill({ path: asset });
  });
  await page.goto('https://local.example/?app');
  await page.locator('input').first().fill(role === 'OWNER' ? '9000000001' : '9000000002');
  await page.locator('input[type=password]').first().fill(password);
  await page.locator('form button[type=submit],form button:not([type])').first().click();
  await page.locator('aside nav button').first().waitFor();
  const main = page.locator('main').last();
  async function go(name) {
    if (page.viewportSize().width < 1024) await page.getByRole('button', {name:'Open menu'}).click();
    await page.locator('aside nav').getByRole('button', {name,exact:true}).click();
    await main.evaluate(el => { el.scrollTop=0; });
    await page.waitForFunction(() => { const main=[...document.querySelectorAll('main')].at(-1); return main && main.innerText.trim().length>15 && !/^loading/i.test(main.innerText.trim()); });
    await page.waitForTimeout(150);
  }
  async function settled() { await page.locator('[inert]').waitFor({state:'detached'}); }
  return {page,main,go,settled,errors,apiCalls};
}

async function testPressUsage({page,main,go,settled,role,state,waitReceipt}) {
  // Complete a contractor job through the actual UI; press records are optional
  // metadata, and must survive the authoritative Worker/D1 write and reload.
  await go('Contractors');
  await main.getByRole('button',{name:/Receive Ready/}).and(main.locator('button[aria-pressed]')).click();
  const issued = (await state()).contractJobs.find(j=>j.id==='demo-job-issued');
  const issuedRow = main.getByRole('row').filter({hasText:issued.number});
  await issuedRow.getByRole('button',{name:'Receive Ready',exact:true}).click();
  const receiptDialog = page.getByRole('dialog',{name:/Receive Ready Goods/});
  await receiptDialog.locator('label').filter({hasText:/^Product/}).locator('select').selectOption('fp1');
  await receiptDialog.getByLabel('Accepted',{exact:true}).fill('25');
  await receiptDialog.getByLabel('Rejected',{exact:true}).fill('1');
  await receiptDialog.getByRole('button',{name:'+ Add Size',exact:true}).click();
  const usedInputs=receiptDialog.getByLabel('Used',{exact:true});
  await usedInputs.nth(0).fill('500');
  await usedInputs.nth(1).fill('100');
  for (let i=1;i<=2;i++) {
    await receiptDialog.getByRole('button',{name:'Add Round',exact:true}).click();
    await receiptDialog.getByLabel('Press / Machine (optional) – Round '+i,{exact:true}).fill('Press 1');
    await receiptDialog.getByLabel('Start (IST) – Round '+i,{exact:true}).fill(issued.date+(i===1?'T08:00':'T08:30'));
    await receiptDialog.getByLabel('End (IST) – Round '+i,{exact:true}).fill(issued.date+(i===1?'T08:30':'T09:15'));
  }
  await receiptDialog.getByRole('button',{name:'Record Receipt',exact:true}).click();
  const recorded = await waitReceipt(d=>d.contractJobs.find(j=>j.id===issued.id)?.status==='RECEIVED');
  const savedJob=recorded.contractJobs.find(j=>j.id===issued.id);
  assert.equal(savedJob.charge,875);
  assert.deepEqual(savedJob.pressUsageRounds.map(r=>r.durationMinutes),[30,45]);
  await receiptDialog.waitFor({state:'detached'});
  await settled();
  await page.reload();
  const hisabRow=main.getByRole('row').filter({hasText:issued.number});
  await hisabRow.getByText('Press rounds: 2',{exact:true}).waitFor();
  await hisabRow.getByRole('button',{name:'Approve',exact:true}).click();
  const details=page.getByRole('dialog',{name:new RegExp(issued.number)});
  assert.match(await details.innerText(),/Round 1 · Press 1/);
  assert.match(await details.innerText(),/Round 2 · Press 1/);
  assert.match(await details.innerText(),/Total press time: 75 min/);
  assert.match(await details.innerText(),/08:00.*08:30/);
  await details.getByRole('button',{name:'Cancel',exact:true}).click();
  console.log(role,'optional contractor press rounds persisted and visible after reload; charge unchanged');
}

try {
  for (const role of ['OWNER','OPERATOR']) {
    const ctx = await makeFixture();
    const { page, main, go, settled, errors, apiCalls } = await openApp(ctx,role);
    const modules = [...common,...(role==='OWNER'?['Profit & Advice','Settings']:['Daily & Weekly'])];
    const state = async () => (await ctx.owner('factory/state')).state;
    const waitReceipt = async predicate => {
      for(let i=0;i<60;i++){
        const data=await state();
        if(predicate(data)) return data;
        await page.waitForTimeout(100);
      }
      throw Error('Expected isolated Worker mutation did not reach D1');
    };
    try {
      if (process.env.PLYFORGE_PRESS_ONLY === '1') {
        await page.setViewportSize({width:320,height:844});
        await testPressUsage({page,main,go,settled,role,state,waitReceipt});
        assert.deepEqual(errors,[]);
        continue;
      }
      const gets=(path,since=0)=>apiCalls.slice(since).filter(c=>c.path==='/api/factory/'+path&&c.method==='GET');
      const homeText=async()=>{
        await main.getByText('Recent Sales Bills',{exact:true}).waitFor();
        return (await main.innerText()).replace(/\s+/g,' ').trim();
      };
      // Only the compact summary is fetched for the initial authenticated Home.
      // Verify metrics actually render and still match the full hydrated view.
      const stagedText=await homeText();
      await page.waitForTimeout(400);
      assert.equal(gets('bootstrap').length,1,role+' initial bootstrap');
      assert.equal(gets('state').length,0,role+' must not fetch full state on Home');
      assert.match(stagedText,/Ready stock/i);
      if(role==='OWNER'){
        assert.match(stagedText,/Net billing · all time/i);
        assert.match(stagedText,/Factory Briefing/i);
        assert.doesNotMatch(stagedText,/Active bills/i);
      }else{
        assert.match(stagedText,/Active bills/i);
        assert.doesNotMatch(stagedText,/Factory Briefing|Net billing · all time/i);
      }
      const beforeHydration=apiCalls.length;
      await go('Purchase & Raw');
      await main.getByText('Purchase & Raw Material',{exact:true}).waitFor();
      assert.equal(gets('state',beforeHydration).length,1,role+' first operational module hydrates once');
      assert.equal(gets('state',beforeHydration)[0].query,'');
      assert.ok(gets('bootstrap')[0].bytes<gets('state',beforeHydration)[0].bytes/5);
      await go('Home');
      assert.equal(await homeText(),stagedText,role+' hydrated Home text must equal staged view');
      assert.equal(gets('state',beforeHydration).length,1,role+' return to Home reuses hydrated workspace');
      console.log(role,'staged Home KPI parity, delayed single full-state hydration',gets('bootstrap')[0].bytes,'vs',gets('state',beforeHydration)[0].bytes,'bytes');
      for (const width of widths) {
        await page.setViewportSize({width,height:844});
        for (const module of modules) {
          await go(module);
          const content=await main.innerText();
          assert.ok(content.length>15, module+' did not render');
          assert.doesNotMatch(content.slice(0,200),/undefined|went wrong|not defined|failed to load/i);
          results.push({role,width,module});
        }
        await go('Contractors');
        for(const name of tabs){
          const button=main.getByRole('button',{name}).and(main.locator('button[aria-pressed]'));
          await button.scrollIntoViewIfNeeded();
          const hit=await button.evaluate(el=>{
            const r=el.getBoundingClientRect();
            return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
          });
          assert.ok(hit,role+' '+width+' '+name+' is obscured or outside viewport');
          await button.click();
          assert.equal(await button.getAttribute('aria-pressed'),'true');
        }
        await main.getByText('Rejected Sheets & Rework',{exact:true}).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('view'),'rework');
        await main.getByRole('button',{ name:'Classify Rejected',exact:true }).click();
        const dialog=page.getByRole('dialog',{name:'Classify Rejected Sheets'});
        await dialog.waitFor();
        await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
        await dialog.waitFor({state:'detached'});
        const ledger=main.getByRole('button',{name:/Contract rates, custody & passbook/i});
        await ledger.click();
        const ledgerDialog=page.getByRole('dialog',{name:'Contract Rates, Custody & Passbook'});
        await ledgerDialog.waitFor();
        await ledgerDialog.getByRole('button',{name:'Close Contract Rates, Custody & Passbook'}).click();
        await ledgerDialog.waitFor({state:'detached'});
        console.log(role,width,'five contractor tabs plus classification and ledger controls hit-tested');
      }
      // The current URL must survive reload, and Back returns to an actual previous ERP tab.
      const beforeDeep=apiCalls.length;
      await page.reload();
      await main.getByText('Rejected Sheets & Rework',{exact:true}).waitFor();
      assert.equal(gets('bootstrap',beforeDeep).length,0,role+' direct operational deep link bypasses summary');
      assert.equal(gets('state',beforeDeep).length,1,role+' direct operational deep link hydrates full once');
      console.log(role,'direct rework deep link uses full state, no summary');
      await main.getByRole('button',{name:/Receive Ready/}).and(main.locator('button[aria-pressed]')).click();
      await page.goBack();
      await main.getByText('Rejected Sheets & Rework',{exact:true}).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('view'),'rework');
      // Recover one sheet and scrap one: the browser must pass scrapQty, not a stale field name.
      const before=await state(), sku=before.finishedProducts.find(p=>p.id==='fp1');
      const row=main.getByRole('row').filter({hasText:'Edge chips need trimming'});
      await row.getByRole('spinbutton',{name:'Recovered sheets'}).fill('1');
      await row.getByRole('spinbutton',{name:'Scrapped sheets'}).fill('1');
      await row.getByRole('button',{name:'Close',exact:true}).click();
      const after=await waitReceipt(d=>d.qualityDispositions.find(r=>r.id==='demo-qa-open')?.status==='CLOSED');
      console.log(role,'actual rework recovery/scrap saved to D1');
      const closed=after.qualityDispositions.find(r=>r.id==='demo-qa-open');
      assert.equal(closed.recoveredQty,1);
      assert.equal(closed.scrapQty,1);
      assert.equal(after.finishedProducts.find(p=>p.id===sku.id).sheetStock,sku.sheetStock+1);
      await settled();
      await go('Godown Stock');
      await main.getByRole('button',{name:'Add Product',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Add Finished Product'});
      await dialog.waitFor();
      await dialog.locator('label').filter({hasText:/^Family/}).locator('select').selectOption('Door');
      await dialog.locator('label').filter({hasText:/^Door Type/}).locator('input').fill('Flush');
      await dialog.locator('label').filter({hasText:/^Product Name/}).locator('input').fill('Browser fixture door');
      await dialog.locator('label').filter({hasText:/^Opening Sheets/}).locator('input').fill('11');
      await dialog.locator('label').filter({hasText:/^Sale Rate/}).locator('input').fill('91.50');
      await dialog.getByRole('button',{name:'Save Product',exact:true}).click();
      await waitReceipt(s=>s.finishedProducts.some(p=>p.name==='Browser fixture door'&&p.sheetStock===11&&p.ratePerSqFt===91.5));
      await dialog.waitFor({state:'detached'});
      await settled();
      console.log(role,'rework recovery/scrap and stock creation persisted through Worker and D1');
      // Major money flow: create a credit sale in the actual billing form, then
      // verify no cash receipt, inventory reduction, and print preview.
      await go('Sales & Bills');
      const beforeSale=await state();
      const saleProduct=beforeSale.finishedProducts.find(p=>p.name==='Browser fixture door');
      const buyer=beforeSale.parties[0];
      await main.getByLabel('Customer',{exact:true}).selectOption(buyer.id);
      await main.getByLabel('Select product',{exact:true}).selectOption(saleProduct.id);
      await main.getByLabel('Sheets',{exact:true}).fill('2');
      await main.getByRole('button',{name:'Add Item',exact:true}).click();
      await main.locator('select').filter({has:page.locator('option',{hasText:/^Credit$/})}).first().selectOption({label:'Credit'});
      page.once('dialog',d=>d.accept());
      await main.getByRole('button',{name:'Save & Print GST Bill',exact:true}).click();
      const sold=await waitReceipt(d=>d.bills.length===beforeSale.bills.length+1);
      const bill=sold.bills[0];
      assert.equal(bill.paidAmount,0);
      assert.equal(bill.status,'UNPAID');
      assert.equal(bill.items[0].productId,saleProduct.id);
      assert.equal(bill.items[0].qty,2);
      assert.equal(sold.partyPayments.length,beforeSale.partyPayments.length);
      assert.equal(sold.finishedProducts.find(p=>p.id===saleProduct.id).sheetStock,9);
      const preview=page.locator('.print-only-sheet');
      await preview.waitFor();
      await page.emulateMedia({media:'print'});
      assert.match(await preview.innerText(),new RegExp(bill.billNumber));
      assert.ok((await page.pdf({format:'A4'})).length>1000);
      await page.emulateMedia({media:'screen'});
      await page.getByRole('button',{name:'Close',exact:true}).and(page.locator('button:not(aside button)')).click();
      await settled();
      console.log(role,'credit sale, zero receipt, stock reduction and printable A4 verified');
      await main.getByRole('button',{name:/^Bills \(/}).click();
      const pager=main.getByRole('navigation',{name:'Register pages'});
      await pager.waitFor();
      assert.equal(await main.locator('tbody tr').count(),50);
      assert.equal(await main.getByText('TEST-PAGE-055',{exact:true}).count(),0);
      await pager.getByRole('button',{name:'Next',exact:true}).click();
      await main.getByText('TEST-PAGE-055',{exact:true}).waitFor();
      await pager.getByRole('button',{name:'Previous',exact:true}).click();
      const search=main.getByLabel('Search bill no, party, vehicle...');
      await search.fill('TEST-PAGE-055');
      await main.getByText('TEST-PAGE-055',{exact:true}).waitFor();
      assert.equal(await main.locator('tbody tr').count(),1);
      await main.getByRole('button',{name:'Cancelled copy',exact:true}).click();
      await page.locator('.print-only-sheet').waitFor();
      const cancelled=page.locator('.print-only-sheet');
      await page.emulateMedia({media:'print'});
      assert.match(await cancelled.innerText(),/CANCELLED/);
      assert.match(await cancelled.innerText(),/Browser print piece 69/);
      const longPdf=await page.pdf({format:'A4'});
      assert.ok((longPdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length>=2);
      await page.emulateMedia({media:'screen'});
      await page.getByRole('button',{name:'Close',exact:true}).and(page.locator('button:not(aside button)')).click();
      console.log(role,'page-size limit, Next/Previous, cross-page search and cancelled invoice preview verified');

      // Simulate a real retained command in this user's local draft namespace.
      // Home must open the transactional workspace on reload and retain the
      // pending command until the user explicitly retries it.
      await go('Home');
      await homeText();
      const latest=await ctx.owner('factory/state');
      const userId=ctx.env.sql.prepare('SELECT id FROM users WHERE role=?').get(role).id;
      const draft={command:{id:crypto.randomUUID(),name:'adjustFinishedStock',args:[saleProduct.id,1,'Browser recovered draft']},expectedVersion:latest.version};
      const key='plyforge.pending.'+userId+'.'+draft.command.id;
      await page.evaluate(({key,draft})=>localStorage.setItem(key,JSON.stringify(draft)),{key,draft});
      const beforePending=apiCalls.length;
      await page.reload();
      await page.getByText('You have unfinished entries. Tap Retry to check and save them.',{exact:true}).waitFor();
      await homeText();
      assert.equal(gets('bootstrap',beforePending).length,0,role+' local drafts bypass staged summary');
      assert.equal(gets('state',beforePending).length,1,role+' pending draft recovery fully hydrates');
      assert.equal(apiCalls.slice(beforePending).filter(c=>c.path==='/api/factory/state'&&c.method==='PUT').length,0);
      assert.equal((await state()).finishedProducts.find(p=>p.id===saleProduct.id).sheetStock,9);
      await page.getByRole('button',{name:'Retry',exact:true}).click();
      await waitReceipt(d=>d.finishedProducts.find(p=>p.id===saleProduct.id)?.sheetStock===10);
      await page.waitForFunction(key=>localStorage.getItem(key)===null,key);
      assert.equal(apiCalls.slice(beforePending).filter(c=>c.path==='/api/factory/state'&&c.method==='PUT').length,1);
      console.log(role,'pending draft bypasses bootstrap, waits for Retry, then persists exactly once');
      await testPressUsage({page,main,go,settled,role,state,waitReceipt});
      assert.deepEqual(errors,[]);
    } finally {
      await page.close();
      ctx.env.sql.close();
    }
  }
  if (process.env.PLYFORGE_PRESS_ONLY === '1') console.log('Verified optional press usage for Owner and Operator.');
  else console.log('Verified',results.length,'module/viewport traversals and 30 contractor tab hit tests.');
} finally {
  await browser.close();
}
