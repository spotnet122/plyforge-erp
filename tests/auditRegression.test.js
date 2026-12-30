import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FactoryStore } from '../src/services/factoryStore.js';
import { todayISO } from '../src/utils/plywoodMath.js';
import { dailyActual } from '../src/utils/factoryCEO.js';
import { analyzeFactory } from '../src/utils/factoryInsights.js';
import { analyzeManpowerAndDemand } from '../src/utils/ceoIntelligence.js';
import { contractorSettlement } from '../src/utils/handover.js';
import { makeEnv, client } from './localD1.js';
import { loadBackupState, loadFactorySnapshot } from '../worker/factorySnapshot.js';
import { applyDelta } from '../src/utils/stateDelta.js';
import { payWindow } from '../src/utils/reconciliation.js';
import { stockRegister } from '../src/utils/registers.js';
const day = todayISO();
function check(id, expected, observed) {
  assert.deepEqual(observed, expected, id);
}
function plant(open = 0) {
  const s = new FactoryStore(null, { emptyOnInit: true });
  s.addRawMaterial({ name: 'Core', unit: 'sheet', stockQty: open, avgCost: 10 });
  s.addSupplier({ name: 'V', phone: '9000000003' });
  s.addFinishedProduct({ name: 'Panel', sheetStock: 0, sqftPerSheet: 10, sizeId: '5x2', minStock: 1 });
  const rawId = s.data.rawMaterials[0].id,
    productId = s.data.finishedProducts[0].id;
  const contractorId = s.addContractor({ name: 'Team', phone: '9000000004', ratePerSheet: 20 }).id;
  const receipt = (qty, cost, opts = {}) =>
    s.inwardRawMaterial({ id: rawId, supplierId: s.data.suppliers[0].id, addQty: qty, unitCost: cost, ...opts });
  const batch = (qty = 1, n = 1, opts = {}) =>
    s.logProductionBatch({ productId, coreId: rawId, coreUsed: qty, aGradeSheets: n, ...opts });
  const job = (qty = 10, good = 5, rejected = 0, extras = {}) => {
    const id = s.issueContractJob({ contractorId, materials: [{ rawId, qty }] }).id;
    s.receiveContractJob({
      jobId: id,
      outputs: [{ productId, goodQty: good, rejectedQty: rejected }],
      rawUsed: { [rawId]: qty },
      ...extras,
    });
    return s.approveContractJob(id);
  };
  const partyId = s.addParty({ name: 'Customer', phone: '9000000005' }).id;
  const doc = (opts = {}) => ({ partyId, billType: 'GST', items: [{ productId, qty: 1, ratePerSqFt: 100 }], ...opts });
  return { s, rawId, productId, receipt, batch, job, contractorId, partyId, doc };
}
test('S01: physical qty after drying and press', async () => {
  const { s, receipt, batch } = plant(100);
  const lot = receipt(50, 10);
  s.recordLotDrying({ lotId: lot.id, workerHours: 4, dryQty: 40 });
  batch(10, 2);
  check('S01: physical qty after drying and press', 130, s.data.rawMaterials[0].stockQty);
  check('S01b: remaining dry lot', 40, s.data.purchaseBills[0].drying.remainingQty);
});
test('S02: value of original ten at 10', async () => {
  const { s, receipt } = plant(10);
  const b = receipt(10, 30);
  s.returnPurchase({ purchaseId: b.id, quantity: 10, reason: 'Return all new goods' });
  const raw = s.data.rawMaterials[0];
  check('S02: value of original ten at 10', 100, raw.stockQty * raw.avgCost);
});
test('S03: credit with vendor carried forward', async () => {
  const { s, receipt } = plant();
  const b = receipt(10, 30, { paidNow: 300 });
  s.returnPurchase({ purchaseId: b.id, quantity: 10, reason: 'Paid goods sent back' });
  check('S03: credit with vendor carried forward', -300, s.data.suppliers[0].payableBalance);
  const refund = { returnId: s.data.purchaseReturns[0].id, amount: 300, mode: 'Bank' };
  s.receiveSupplierRefund(refund);
  assert.equal(s.data.suppliers[0].payableBalance, 0);
  assert.throws(() => s.receiveSupplierRefund(refund), /exceeds/);
});
test('S04: reusable balance of the only dry lot', async () => {
  const { s, rawId, receipt, contractorId, productId } = plant();
  const lot = receipt(30, 10);
  s.recordLotDrying({ lotId: lot.id, workerHours: 4, dryQty: 30 });
  const jobId = s.issueContractJob({ contractorId, materials: [{ rawId, lotId: lot.id, qty: 20 }] }).id;
  s.recordContractPressRun({
    jobId,
    machine: 'P1',
    start: day + 'T08:00',
    end: day + 'T09:00',
    cycles: 1,
    productId,
    goodQty: 2,
  });
  s.receiveContractJob({ jobId, rawReturns: [{ rawId, qty: 5 }], rawUsed: { [rawId]: 15 } });
  check('S04: reusable balance of the only dry lot', 15, s.data.purchaseBills[0].drying.remainingQty);
});
test('S05: zero-input press with 50 accepted units blocked', async () => {
  const { s, batch } = plant(1);
  let accepted = false;
  try {
    batch(0, 50);
    accepted = true;
  } catch {}
  check('S05: zero-input press with 50 accepted units blocked', false, accepted);
});
test('C01: analytics after advance and deduction', async () => {
  const { s, job, contractorId } = plant(30);
  const j = job(10, 5);
  s.recordContractorAdjustment({ jobId: j.id, contractorId, amount: 40, type: 'ADVANCE' });
  s.recordContractorAdjustment({ jobId: j.id, contractorId, amount: 10, type: 'DEDUCTION' });
  const payable = contractorSettlement(s.data, j).payable;
  check('C01: analytics after advance and deduction', payable, analyzeFactory(s.data).metrics.contractorDues);
  s.payContractor({ jobId: j.id, amount: payable });
  check('C01b: settled contractor dues', 0, analyzeFactory(s.data).metrics.contractorDues);
});
test('S06: stock after rework within 0.5 of allocated cost plus 20', async () => {
  const { s, job, productId } = plant(30);
  const j = job(10, 5, 1);
  const q = s.classifyRejectedGoods({ jobId: j.id, productId, qty: 1, outcome: 'REWORK', reason: 'edge' });
  const value = () => {
    let p = s.data.finishedProducts[0];
    return p.sheetStock * p.sqftPerSheet * p.prodCostPerSqFt;
  };
  const before = value();
  s.completeRework({ dispositionId: q.id, recoveredQty: 1, scrapQty: 0, additionalCost: 20 });
  check('S06: stock after rework within 0.5 of allocated cost plus 20', true, Math.abs(value() - before - 20) < 0.5);
});
test('A01: contractor cost vs in-house 50', async () => {
  const { s, job, batch } = plant(30);
  s.addExpense({ amount: 100, title: 'Job overhead' });
  const j = job(10, 5, 0, { expenseIds: [s.data.expenses[0].id] });
  batch(10, 5, { otherCost: 150 });
  const comparison = analyzeManpowerAndDemand(s.data).costCompare[0];
  check(
    'A01: contractor cost vs in-house 50',
    [(j.rawCost + j.charge + j.overhead) / 5, 'IN_HOUSE'],
    [comparison.ctrPerSheet, comparison.winner]
  );
});
test('A02: equal daily and manpower approved output', async () => {
  const { s, job } = plant(100);
  const emp = s.addEmployee({ name: 'Press team', basePay: 500 });
  s.setAttendance({ empId: emp.id, date: day, status: 'P' });
  job(40, 20);
  check(
    'A02: equal daily and manpower approved output',
    dailyActual(s.data, day).accepted,
    analyzeManpowerAndDemand(s.data).latestDay?.acceptedSheets
  );
});
test('A03: no staffing shortage when finished stock 110 covers 80', async () => {
  const { s, batch, doc, productId } = plant(100);
  const emp = s.addEmployee({ name: 'Worker', basePay: 500 });
  s.setAttendance({ empId: emp.id, date: day, status: 'P' });
  batch(10, 10);
  s.adjustFinishedStock(productId, 100, 'physical count');
  const q = s.createQuotation(doc({ items: [{ productId, qty: 80, ratePerSqFt: 1 }] }));
  s.createSalesOrderFromQuote(q.id);
  const gap = analyzeManpowerAndDemand(s.data).demandGap;
  check('A03: no staffing shortage when finished stock 110 covers 80', false, gap.status === 'SHORT_STAFF');
});
test('W01: payout for one recorded shift', async () => {
  const { s } = plant();
  const e = s.addEmployee({ name: 'Daily', basePay: 500 });
  const empId = e.id;
  s.setAttendance({ empId, date: day, status: 'P' });
  for (const label of ['Weekly Payout (A)', 'Weekly Payout (B)']) {
    try {
      s.settlePayroll({ empId, ...payWindow(e, day), periodLabel: label, daysWorked: 1, otHours: 0, grossEarned: 500 });
    } catch {}
  }
  check(
    'W01: payout for one recorded shift',
    500,
    s.data.salaryPayouts.reduce((v, p) => v + p.netPaid, 0)
  );
  assert.throws(() => s.setAttendance({ empId, date: day, status: 'A' }), /paid/);
  check('W02: after payroll paid day cannot silently become absent', 'P', s.data.attendance[empId + '__' + day].status);
});
test('B01: explicit zero rate on direct quote conversion', async () => {
  const { s, batch, doc, productId } = plant(20);
  batch(5, 5);
  const quote = s.createQuotation(doc({ gstRate: 0 }));
  const bill = s.convertQuotationToBill(quote.id, 'GST');
  check('B01: explicit zero rate on direct quote conversion', quote.grandTotal, bill.grandTotal);
});
test('B02: amount left after returning goods with freight retained', async () => {
  const { s, batch, doc, productId } = plant(20);
  batch(5, 5);
  const bill = s.createBill(doc({ freightCharges: 100 }));
  s.createCreditNoteReturn({ origBillId: bill.id, returnQtyByProduct: { [productId]: 1 } });
  check('B02: amount left after returning goods with freight retained', 118, s.data.parties[0].balance);
});
test('B03: credit-only cannot simultaneously be fully collected', async () => {
  const { s, batch, doc } = plant(20);
  batch(5, 5);
  assert.throws(() => s.createBill(doc({ paymentMode: 'Credit', paidAmount: 1180 })), /Credit sales/);
  const b = s.createBill(doc({ paymentMode: 'Credit', paidAmount: 0 }));
  assert.equal(b.status, 'UNPAID');
  assert.equal(s.data.partyPayments.length, 0);
  check(
    'B03: credit-only cannot simultaneously be fully collected',
    false,
    b.status === 'PAID' && s.data.partyPayments[0]?.mode === 'Credit'
  );
});
test('D01: challan round trip no sale', async () => {
  const { s, productId } = plant(20);
  s.adjustFinishedStock(productId, 10, 'opening physical count');
  const item = s.data.finishedProducts[0];
  const dc = s.createChallan({
    productId,
    qty: 3,
    date: day,
    party: 'Workshop',
    purpose: 'Polish',
    vehicle: 'Test',
    destination: 'Bay',
  });
  s.cancelChallan({ id: dc.id, returned: true, reason: 'Complete' });
  check('D01: challan round trip no sale', [item.sheetStock, 0], [s.data.finishedProducts[0].sheetStock, s.data.bills.length]);
});
const baseOwner = { name: 'Audit Owner', phone: '9000000001', password: crypto.randomUUID(), setupKey: 'local-fixture-key' };
const op = (api, v, name, ...args) =>
  api('factory/state', { expectedVersion: v, command: { name, args, id: crypto.randomUUID() } }, 'PUT');
async function start() {
  const env = makeEnv(),
    api = client(env);
  const res = await api('auth/setup', baseOwner);
  if (res.status !== 201) throw Error('Fixture setup failed');
  return { env, api };
}
test('DB01: readiness when migration 0002 absent', async () => {
  const { env, api } = await start();
  // Replace the in-memory fixture with only the original schema.
  const old = makeEnv();
  const { DatabaseSync } = await import('node:sqlite');
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('migrations/0001_initial_factory.sql', 'utf8'));
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      function bind(...args) {
        return {
          bind,
          first: () => stmt.get(...args),
          all: () => ({ results: stmt.all(...args) }),
          run: () => ({ meta: { changes: stmt.run(...args).changes } }),
        };
      }
      return bind();
    },
    batch(stmts) {
      sql.exec('BEGIN');
      try {
        const rows = stmts.map((q) => q.run());
        sql.exec('COMMIT');
        return rows;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const oldApi = client({ ...old, DB: db });
  const h = await oldApi('health');
  const setup = await oldApi('auth/setup', baseOwner);
  const rows = sql.prepare('select count(*) as n from users').get().n;
  check('DB01: readiness when migration 0002 absent', false, h.ok);
  check('DB01b: failed setup leaves zero owners', 0, setup.status >= 400 ? rows : 0);
  sql.close();
  old.sql.close();
  env.sql.close();
});
test('DB02: pre-upgrade backup has pre-save version and expenses', async () => {
  const { env, api } = await start();
  const initial = (await api('factory/state')).state;
  env.sql.prepare("update factory_state set data_json=? where id='main'").run(JSON.stringify(initial));
  const result = await op(api, 1, 'addExpense', { amount: 100, title: 'First post upgrade' });
  const backup = env.sql.prepare("select * from factory_backups where reason='Pre-Row-Upgrade Checkpoint'").get();
  const recovered = await loadBackupState(env.DB, backup);
  check('DB02: pre-upgrade backup has pre-save version and expenses', [1, 0], [backup.version, recovered.expenses.length]);
  check('DB02b: row mode works with both migrations', 200, result.status);
  env.sql.close();
});
test('DB03: unique references across staff and web', async () => {
  const { env, api } = await start();
  const entry = { name: 'Local buyer', phone: '9000000032' };
  const first = await op(api, 1, 'addInquiry', entry);
  const inquiry = await api('public/inquiries', { ...entry, name: 'Different buyer' });
  const rows = (await api('factory/state')).state.inquiries;
  check('DB03: unique references across staff and web', 2, new Set(rows.map((r) => r.number)).size);
  const observed = await api('factory/version');
  check('DB04: new web lead changes only inquiry revision', [first.version, 1], [observed.version, observed.inquiryRevision]);
  env.sql.close();
});
test('DB05: visible leads before next user save', async () => {
  const { env, api } = await start();
  // Model a backlog directly in the disposable database, without network traffic.
  const stmt = env.sql.prepare(
    "INSERT INTO inquiries (id,number,date,name,phone,city,product,grade,size,qty,note,status,created_at) VALUES (?,?,?,?,?,'','','','',1,'','NEW',?)"
  );
  for (let i = 0; i < 201; i++) stmt.run('T' + i, 'INQ-' + i, day, 'Local test', '9000000001', new Date(i * 1000).toISOString());
  const rows = (await api('factory/state')).state.inquiries;
  check('DB05: visible leads before next user save', 201, rows.length);
  const saved = await api('backups', {});
  const backup = env.sql.prepare('select * from factory_backups where id=?').get(saved.id);
  check('DB05b: leads in manual factory backup before sync', 201, (await loadBackupState(env.DB, backup)).inquiries.length);
  env.sql.close();
});
test('DB06: version corresponds to data read', async () => {
  const { env, api } = await start();
  // Inject an ordinary concurrent write between a snapshot's two reads.
  let inserted = false;
  const adapter = {
    prepare(sql) {
      const st = env.DB.prepare(sql);
      if (!sql.includes('FROM factory_records ORDER BY')) return st;
      return {
        async all() {
          if (!inserted) {
            inserted = true;
            await op(api, 1, 'addExpense', { amount: 1, title: 'Concurrent save' });
          }
          return st.all();
        },
      };
    },
  };
  const copy = await loadFactorySnapshot(adapter);
  check('DB06: version corresponds to data read', copy.data.expenses.length + 1, copy.version);
  env.sql.close();
});
test('DB07: large register remains intact', async () => {
  const { env, api } = await start();
  const snapshot = (await api('factory/state')).state;
  snapshot.bills = Array.from({ length: 3500 }, (_, i) => ({
    id: 'T' + i,
    billNumber: 'T' + i,
    date: day,
    items: [],
    status: 'PAID',
    note: 'a'.repeat(590),
  }));
  const write = await op(api, 1, 'importBackupJSON', JSON.stringify(snapshot));
  const updated = await api(
    'factory/state',
    {
      compact: true,
      expectedVersion: write.version,
      command: { name: 'addExpense', args: [{ amount: 5, title: 'Light' }], id: crypto.randomUUID() },
    },
    'PUT'
  );
  const copy = applyDelta(write.state, updated.delta);
  assert.deepEqual(copy, (await api('factory/state')).state);
  check('DB07: large register remains intact', 3500, copy.bills.length);
  const bytes = Buffer.byteLength(JSON.stringify(updated));
  check('DB07b: one small save replies under 100 KB', true, bytes < 100000);
  env.sql.close();
});
test('C02: no output with every issued unit returned unused', async () => {
  const { s, rawId, productId, contractorId } = plant(30);
  const jobId = s.issueContractJob({ contractorId, materials: [{ rawId, qty: 10 }] }).id;
  let posted = false;
  try {
    s.receiveContractJob({
      jobId,
      outputs: [{ productId, goodQty: 10 }],
      rawReturns: [{ rawId, qty: 10 }],
      rawUsed: { [rawId]: 0 },
    });
    s.approveContractJob(jobId);
    posted = true;
  } catch {}
  check('C02: no output with every issued unit returned unused', false, posted);
});
test('P01: no implied payment from inconsistent credit when paidNow=0', async () => {
  const { s, receipt } = plant();
  assert.throws(() => receipt(10, 10, { paidNow: 0, creditAmount: 30 }), /payment and credit/i);
  const cash = receipt(10, 10, { paidNow: 0 }).paidAmt;
  check('P01: no implied payment from inconsistent credit when paidNow=0', 0, cash);
});
test('C03: reject press time before issue date', async () => {
  const { s, receipt, rawId, contractorId, productId } = plant();
  const lot = receipt(10, 10);
  s.recordLotDrying({ lotId: lot.id, dryQty: 10, workerHours: 1, date: day });
  const jobId = s.issueContractJob({ contractorId, materials: [{ rawId, lotId: lot.id, qty: 8 }] }).id;
  let saved = false;
  try {
    s.recordContractPressRun({
      jobId,
      machine: 'P1',
      start: '2020-01-01T08:00',
      end: '2020-01-01T09:00',
      cycles: 1,
      productId,
      goodQty: 5,
    });
    saved = true;
  } catch {}
  check('C03: reject press time before issue date', false, saved);
});
test('W03: flag assignment of 8 hours to absent worker', async () => {
  const { s } = plant();
  const emp = s.addEmployee({ name: 'Worker', basePay: 500 });
  s.setAttendance({ empId: emp.id, date: day, status: 'A' });
  assert.throws(() => s.setAttendance({ empId: emp.id, date: day, status: 'A', otHours: 3 }), /overtime/);
  let posted = false;
  try {
    s.assignWorker({ empId: emp.id, date: day, task: 'Drying', hours: 8 });
    posted = true;
  } catch {}
  check('W03: flag assignment of 8 hours to absent worker', false, posted);
});
test('F01: preserve explicit numeric zero minimum stock', async () => {
  const { s, doc } = plant();
  const specs = {
    name: 'Front door',
    doorType: 'Flush',
    frame: 'Teak',
    grade: 'DOOR',
    finish: 'Walnut',
    design: 'FL-01',
    sqftPerSheet: 21,
    sheetStock: 4,
    minStock: 0,
  };
  s.addFinishedProduct(specs);
  const product = s.data.finishedProducts[0];
  check('F01: preserve explicit numeric zero minimum stock', 0, product.minStock);
  const b = s.createBill(doc({ items: [{ productId: product.id, qty: 1, ratePerSqFt: 100 }] }));
  check('F02: bill snapshots identifying design code', true, JSON.stringify(b.items[0]).includes('FL-01'));
  let saved = false;
  try {
    s.addFinishedProduct(specs);
    saved = true;
  } catch {}
  check('F03: warn or stop exact duplicate finished master', false, saved);
});
test('S07: reconcile press cost to recorded inventory when B output ignored', async () => {
  const { s, batch } = plant(40);
  batch(10, 5, { bGradeSheets: 5 });
  const fp = s.data.finishedProducts[0];
  check(
    'S07: reconcile press cost to recorded inventory when B output ignored',
    100,
    fp.sheetStock * fp.sqftPerSheet * fp.prodCostPerSqFt
  );
});
