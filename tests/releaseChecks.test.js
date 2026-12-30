import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { makeEnv, client } from './localD1.js';
import { FactoryStore } from '../src/services/factoryStore.js';
import { todayISO } from '../src/utils/plywoodMath.js';
import { payWindow, wages } from '../src/utils/reconciliation.js';
import { stockRegister, jobPortion, plannedDemand } from '../src/utils/registers.js';
import { applyDelta, stateDelta } from '../src/utils/stateDelta.js';
const day = todayISO();
const owner = { name: 'Test Owner', phone: '9000000001', password: crypto.randomUUID(), setupKey: 'local-fixture-key' };
test('D1 migrations produce the expected table columns on first and subsequent runs', () => {
  const db = new DatabaseSync(':memory:');
  const { sql } = makeEnv();
  const tables = (conn) =>
    Object.fromEntries(
      conn
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all()
        .map(({ name }) => [name, conn.prepare('PRAGMA table_info(' + name + ')').all()])
    );
  for (let run = 0; run < 2; run++) {
    for (const file of ['0001_initial_factory.sql', '0002_row_storage.sql', '0003_security_indexes.sql', '0004_public_inquiry_guard.sql', '0005_register_date_index.sql'])
      db.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
    assert.deepEqual(tables(db), tables(sql));
    const indexes = conn => conn.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type='index' ORDER BY name").all();
    assert.deepEqual(indexes(db), indexes(sql));
  }
  db.close();
  sql.close();
});
test('Session insert failure during setup never leaves a stranded Owner', async () => {
  const env = makeEnv(),
    request = client(env);
  env.sql.exec("CREATE TRIGGER fail_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT,'fixture'); END");
  assert.equal((await request('auth/setup', owner)).status, 500);
  assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  env.sql.exec('DROP TRIGGER fail_session');
  assert.equal((await request('auth/setup', owner)).status, 201);
  env.sql.close();
});
test('Owner can reach a manual checkpoint beyond the first page and JSON export is logged', async () => {
  const env = makeEnv(),
    req = client(env);
  await req('auth/setup', owner);
  const ids = new Set();
  for (let i = 0; i < 24; i++) ids.add((await req('backups', {})).id);
  const a = await req('backups'),
    b = await req('backups?offset=20');
  assert.equal(a.hasMore, true);
  assert.equal(b.hasMore, false);
  assert.deepEqual(new Set([...a.backups, ...b.backups].map((x) => x.id)), ids);
  assert.equal((await req('factory/export', {})).status, 200);
  assert.ok((await req('audit-logs')).logs.some((r) => r.action === 'JSON_EXPORT'));
  env.sql.close();
});
test('Bulk attendance ignores marked workers, locks paid shifts even with altered labels and verifies amounts', () => {
  const s = new FactoryStore(null, { emptyOnInit: true });
  const staff = ['A', 'B', 'C'].map((name) => s.addEmployee({ name, basePay: 500 }));
  const empIds = staff.map((x) => x.id);
  s.setAttendance({ empId: empIds[0], date: day, status: 'A' });
  s.setAttendance({ empId: empIds[1], date: day, status: 'HD' });
  assert.equal(s.markUnmarkedPresent({ date: day, empIds }), 1);
  assert.deepEqual(
    empIds.map((k) => s.data.attendance[k + '__' + day].status),
    ['A', 'HD', 'P']
  );
  const emp = staff[1],
    range = payWindow(emp, day);
  const pay = { ...range, empId: emp.id, daysWorked: 0.5, otHours: 0, grossEarned: 250, periodLabel: 'Week' };
  assert.throws(() => s.settlePayroll({ ...pay, grossEarned: 500 }), /changed/);
  const voucher = s.settlePayroll(pay);
  assert.equal(voucher.netPaid, 250);
  s.correctPaidShift({ payoutId: voucher.id, date: day, status: 'P', otHours: 0, reason: 'Reviewed by supervisor' });
  assert.equal(s.data.salaryPayouts[0].corrections[0].estimatedDifference, 250);
  assert.equal(s.data.salaryPayouts[0].netPaid, 250);
  assert.equal(wages(s.data, emp, range.from, range.to).days, 0);
  assert.throws(() => s.setAttendance({ empId: emp.id, status: 'P', date: day }), /paid/);
  assert.throws(() => s.settlePayroll({ ...pay, periodLabel: 'Other' }), /unpaid/);
});
test('Cross-month stock register includes manual differences, returns, voids and a separate challan', () => {
  const data = {
    finishedProducts: [{ id: 'd', name: 'Door', openingStock: 10, createdOn: '2026-01-01', sizeId: '7x3' }],
    stockAdjustments: [{ productId: 'd', date: '2026-01-10', delta: 3 }],
    bills: [{ date: '2026-01-12', billNumber: 'B', items: [{ productId: 'd', qty: 4 }], status: 'VOID', voidedOn: '2026-02-05' }],
    creditNotes: [{ origBillNumber: 'B', date: '2026-01-15', items: [{ productId: 'd', qty: 1 }] }],
    challans: [{ date: '2026-01-18', productId: 'd', qty: 2, status: 'RETURNED', closedOn: '2026-02-01' }],
  };
  const [jan] = stockRegister(data, '2026-01-01', '2026-01-31'),
    [feb] = stockRegister(data, '2026-02-01', '2026-02-28');
  assert.equal(jan.closing, 8);
  assert.equal(feb.opening, 8);
  assert.equal(feb.closing, 13);
});
test('Mixed-area jobs conserve cost and a future order is not a current shortage', () => {
  const products = [
    { id: 'one', sqftPerSheet: 12, sheetStock: 7, minStock: 0 },
    { id: 'two', sqftPerSheet: 24, sheetStock: 0, minStock: 0 },
  ];
  const job = {
    costBasis: 'AREA',
    outputs: products.map((p) => ({ productId: p.id, goodQty: 1 })),
    charge: 50,
    rawCost: 100,
    overhead: 30,
  };
  assert.deepEqual(
    job.outputs.map((o) => jobPortion(job, o, products)),
    [60, 120]
  );
  const plan = plannedDemand(
    products,
    [{ items: [{ productId: 'one', qty: 6 }] }, { items: [{ productId: 'two', qty: 20 }], deliveryDate: '2026-12-18' }],
    [],
    '2026-12-01'
  );
  assert.deepEqual([plan.covered, plan.laterQty, plan.totalDemand], [6, 20, 0]);
});
test('Ordinary command delta, map update and head/tail splice preserve the exact acknowledged snapshot', () => {
  const old = { x: [1, 2, 3], y: [{ a: 1 }], attendance: {}, remove: true };
  const updated = { x: [1, 7, 8, 3], y: [], attendance: { id: 'P' }, add: 'ok' };
  assert.deepEqual(applyDelta(old, stateDelta(old, updated)), updated);
  assert.deepEqual(old.x, [1, 2, 3]);
});
test('Credit, paid and unpaid returns preserve freight policy and immutable cancellations', () => {
  const s = new FactoryStore(null, { emptyOnInit: true });
  const partyId = s.addParty({ name: 'Dealer', phone: '9000000055' }).id;
  s.addFinishedProduct({ name: 'Door', grade: 'DOOR', doorType: 'Flush', sheetStock: 12, sqftPerSheet: 10 });
  const productId = s.data.finishedProducts[0].id;
  const doc = { partyId, billType: 'GST', gstRate: 18, items: [{ productId, qty: 1, ratePerSqFt: 100 }], freightCharges: 100 };
  const b = s.createBill({ ...doc, paymentMode: 'Cash', paidAmount: 1298 });
  const ret = s.createCreditNoteReturn({ origBillId: b.id, returnQtyByProduct: { [productId]: 1 }, includeCharges: true });
  assert.equal(ret.refundDue, 1298);
  assert.equal(ret.returnedCharges, 100);
  const other = s.createBill({ ...doc, paymentMode: 'Credit', paidAmount: 0 });
  assert.throws(() => s.voidBill(other.id), /reason/);
  s.voidBill(other.id, 'Wrong customer', 'Operator');
  assert.equal(s.data.bills[0].voidedBy, 'Operator');
  assert.equal(s.data.finishedProducts[0].sheetStock, 12);
});
