import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, client } from './localD1.js';
import { FactoryStore, operations } from '../src/services/factoryStore.js';
import { todayISO } from '../src/utils/plywoodMath.js';
import { bookRows, briefing, custody } from '../src/utils/control.js';
import { dueFor } from '../src/utils/finance.js';
import { saveCommand } from '../worker/transactions.js';
const date = todayISO(),
  pass = 'Example-password-' + crypto.randomUUID();
const owner = { name: 'Owner', phone: '9000000001', password: pass, setupKey: 'local-fixture-key' };
const operator = { name: 'Operator', phone: '9000000002', password: pass, role: 'OPERATOR' };
const command = (name, ...args) => ({ name, args, id: crypto.randomUUID() });
test('Two seats, password change, no third user, no operator restore, revocation, atomic version and retry', async () => {
  const env = makeEnv(),
    a = client(env),
    b = client(env);
  assert.equal((await a('auth/signup', owner)).status, 403);
  assert.equal((await a('auth/setup', { ...owner, setupKey: '' })).status, 403);
  assert.equal((await a('auth/setup', owner)).status, 201);
  assert.equal((await a('auth/setup', owner)).status, 403);
  assert.equal((await a('users', { ...operator, role: 'OWNER' })).status, 400);
  const seat = await a('users', operator);
  assert.equal(seat.status, 201);
  assert.equal((await a('users', { ...operator, phone: '9000000003' })).status, 409);
  assert.equal((await b('auth/login', { identifier: operator.phone, password: pass })).status, 200);
  assert.equal((await b('factory/state')).status, 403);
  assert.equal((await b('auth/change-password', { newPassword: pass + 'x' })).status, 200);
  assert.equal((await b('users')).status, 403);
  assert.equal((await b('backups/restore', {})).status, 403);
  const send = (request, c, v) => request('factory/state', { expectedVersion: v, command: c }, 'PUT');
  assert.equal((await send(b, command('startEmptyFactory'), 1)).status, 403);
  assert.equal((await b('factory/state', { state: {} }, 'PUT')).status, 400);
  const entry = command('addRawMaterial', { name: 'Fanthi', stockQty: 20, unit: 'ft' });
  const first = await send(b, entry, 1);
  assert.equal(first.status, 200, first.error);
  assert.equal(first.version, 2);
  assert.deepEqual((await send(b, entry, 1)).state, first.state);
  assert.equal((await send(a, command('addExpense', { amount: 50, title: 'Labour' }), 1)).status, 409);
  const stale = await saveCommand(env.DB, { version: 1 }, first.state, { id: 'x', role: 'OWNER', name: 'x' }, command('addParty'));
  assert.equal(stale, false);
  const current = await a('factory/state');
  assert.equal(current.state.rawMaterials.length, 1);
  const backup = (await a('backups')).backups[0];
  assert.equal(backup.version, 2);
  assert.equal((await send(b, command('addExpense', { amount: 100, title: 'Power' }), 2)).status, 403);
  assert.equal((await send(a, command('addExpense', { amount: 100, title: 'Power' }), 2)).status, 200);
  assert.equal((await a('backups/restore', { backupId: backup.id, expectedVersion: 2 })).status, 409);
  assert.equal((await a('backups/restore', { backupId: backup.id, expectedVersion: 3 })).version, 4);
  const undo = (await a('backups')).backups.find((x) => x.reason === 'Before CLOUD_RESTORE');
  assert.equal(undo.version, 3);
  assert.equal((await a('backups/restore', { backupId: undo.id, expectedVersion: 4 })).state.expenses[0].amount, 100);
  assert.equal((await a('users/' + seat.id, { role: 'OPERATOR', isActive: false }, 'PATCH')).status, 200);
  assert.equal((await b('factory/state')).status, 401);
  for (const name of operations) assert.equal(typeof FactoryStore.prototype[name], 'function');
});
function shop() {
  const s = new FactoryStore(null, { emptyOnInit: true });
  s.addFinishedProduct({ name: 'Panel', doorType: 'Panel', sizeId: '5x2', sqftPerSheet: 10, sheetStock: 20 });
  const p = s.addParty({ name: 'Customer', phone: '9876543210' });
  const productId = s.data.finishedProducts[0].id;
  const bill = (rates = [100], billType = 'NON_GST') =>
    s.createBill({ partyId: p.id, billType, items: rates.map((ratePerSqFt) => ({ productId, qty: 1, ratePerSqFt })) });
  return { s, p, productId, bill };
}
test('One ledger, FIFO receipts, credit notes at original line rates and no duplicate collection', () => {
  const { s, p, bill, productId } = shop();
  const first = bill(),
    other = bill([100, 50]);
  s.receivePartyPayment({ partyId: p.id, amount: 1000 });
  assert.throws(() => s.collectBillDue({ billId: first.id, amount: 1000 }));
  const ret = () => s.createCreditNoteReturn({ origBillId: other.id, returnQtyByProduct: { [productId]: 1 } });
  assert.equal(ret().grandTotal, 1000);
  assert.equal(ret().grandTotal, 500);
  assert.equal(dueFor(s.data, other), 0);
  assert.throws(() => s.collectBillDue({ billId: other.id, amount: 1 }));
  assert.equal(s.data.parties[0].balance, 0);
  assert.equal(s.data.creditNotes[0].refundDue, 0);
  assert.equal(bill([100], 'GST').grandTotal, 1180);
});
test('Custody balances, explicit consumption, measured rates and company overhead', () => {
  const { s, productId } = shop();
  const c = s.addContractor({ name: 'Worker', phone: '9000000010', ratePerSheet: 20 });
  const contractorId = c.id;
  s.addRawMaterial({ name: 'Fanthi', stockQty: 100, unit: 'ft', avgCost: 10 });
  const rawId = s.data.rawMaterials[0].id;
  const job = s.issueContractJob({ contractorId, materials: [{ rawId, qty: 70 }] });
  assert.equal(briefing(s.data).stock[0][4], 100);
  s.saveWorkRate({ contractorId, productId, unit: 'sqft', task: 'Assembly', rate: 4 });
  s.addExpense({ date, amount: 150, title: 'Diesel' });
  s.receiveContractJob({
    jobId: job.id,
    outputs: [{ productId, goodQty: 4, rejectedQty: 1 }],
    rawUsed: { [rawId]: 50 },
    rawWaste: [{ rawId, qty: 3 }],
    rawReturns: [{ rawId, qty: 7 }],
    rateLines: [{ id: s.data.workRates[0].id }],
    expenseIds: [s.data.expenses[0].id],
  });
  assert.equal(custody(s.data)[0].held, 10);
  assert.throws(() => s.approveContractJob(job.id), /Reconcile/);
  s.resolveCustody({ jobId: job.id, rawId, quantity: 10, kind: 'returnedQty' });
  const done = s.approveContractJob(job.id);
  assert.equal(done.rawCost, 530);
  assert.equal(done.charge, 160);
  assert.equal(done.overhead, 150);
  assert.equal(s.data.rawMaterials[0].stockQty, 47);
  assert.equal(s.data.finishedProducts[0].sheetStock, 24);
  assert.equal(bookRows(s.data).length, 1);
  const emp = s.addEmployee({ name: 'Shared labour', sourceId: c.id, inContract: true });
  for (const task of ['Drying', 'Assembly']) s.assignWorker({ empId: emp.id, task, date, hours: 4 });
  assert.throws(() => s.assignWorker({ empId: emp.id, task: 'Extra', date, hours: 20 }));
  assert.throws(() => s.recordAdvance({ empId: emp.id, amount: 10 }), /twice/);
});
test('Challan movement never bills a customer, cancellation is one-shot', () => {
  const { s, productId } = shop();
  const c = s.createChallan({ productId, qty: 7, date, party: 'Repairer', purpose: 'Repair', vehicle: 'UP', destination: 'Plant' });
  assert.equal(s.data.finishedProducts[0].sheetStock, 13);
  assert.equal(s.data.bills.length, 0);
  s.cancelChallan({ id: c.id, reason: 'Back', returned: true });
  assert.equal(s.data.finishedProducts[0].sheetStock, 20);
  assert.throws(() => s.cancelChallan({ id: c.id, reason: 'Back' }));
});
test('Purchased material, freight, supplier tax, debit note and cash transfer', () => {
  const { s } = shop();
  s.addRawMaterial({ name: 'Core', unit: 'sheet' });
  s.addSupplier({ name: 'Vendor', phone: '9111111111' });
  const receipt = s.inwardRawMaterial({
    id: s.data.rawMaterials[0].id,
    supplierId: s.data.suppliers[0].id,
    addQty: 10,
    unitCost: 100,
    freight: 100,
    paidNow: 200,
    purchaseDetails: { documentType: 'GST_INVOICE', gstRate: 18 },
  });
  assert.equal(receipt.totalAmt, 1298);
  assert.equal(s.data.rawMaterials[0].avgCost, 110);
  s.returnPurchase({ purchaseId: receipt.id, quantity: 2, reason: 'Wrong grade' });
  assert.equal(s.data.suppliers[0].payableBalance, 862);
  assert.throws(() => s.returnPurchase({ purchaseId: receipt.id, quantity: 9, reason: 'Wrong grade' }));
  s.recordCash({ kind: 'Cash to bank', date, amount: 150, note: 'Deposit' });
  assert.equal(
    bookRows(s.data).reduce((n, r) => n + r.value, 0),
    -200
  );
});

test('Large registers survive checkpoint, reload, filtered search, restore, cleanup and a new version', async () => {
  const env = makeEnv(),
    a = client(env);
  await a('auth/setup', owner);
  const snapshot = (await a('factory/state')).state;
  snapshot.bills = Array.from({ length: 3500 }, (_, i) => ({
    id: String(i),
    billNumber: 'CHECK-' + i,
    date,
    status: 'PAID',
    items: [],
    note: 'a'.repeat(590),
  }));
  const send = (c, v) => a('factory/state', { expectedVersion: v, command: c }, 'PUT');
  const first = await send(command('importBackupJSON', JSON.stringify(snapshot)), 1);
  assert.equal(first.status, 200, first.error);
  const copy = await a('backups', {});
  assert.equal((await a('factory/state')).state.bills[3320].billNumber, 'CHECK-3320');
  const search = await a('factory/records?kind=sales&q=CHECK-3320');
  assert.equal(search.records[0].reference, 'CHECK-3320');
  const reset = await send(command('startEmptyFactory'), 2);
  assert.equal(reset.state.bills.length, 0);
  assert.equal((await a('backups/restore', { backupId: copy.id, expectedVersion: 3 })).state.bills.length, 3500);
  env.sql.exec("UPDATE factory_state SET version=24 WHERE id='main'");
  assert.equal((await send(command('addExpense', { title: 'test', amount: 2 }), 24)).status, 200);
  assert.equal((await a('factory/state')).state.bills.length, 3500);
  assert.ok(env.sql.prepare('SELECT max(length(data_json)) as n FROM factory_state').get().n < 1000000);
});

test('Owner and operator share continuous bill sequences and a stale save cannot erase the first sale', async () => {
  const env = makeEnv(),
    a = client(env),
    b = client(env);
  await a('auth/setup', owner);
  await a('users', operator);
  await b('auth/login', { identifier: operator.phone, password: pass });
  await b('auth/change-password', { newPassword: pass + 'z' });
  const { s, p, productId } = shop();
  const send = (client, cmd, v) => client('factory/state', { command: cmd, expectedVersion: v }, 'PUT');
  const initial = await send(a, command('importBackupJSON', s.exportBackupJSON()), 1);
  assert.equal(initial.status, 200);
  let version = 2;
  for (const type of ['GST', 'GST', 'NON_GST', 'NON_GST']) {
    const cmd = command('createBill', {
      partyId: p.id,
      billType: type,
      items: [{ productId, qty: 1, ratePerSqFt: 100 }],
      vehicleNo: 'up 123',
    });
    const result = await send(b, cmd, version);
    assert.equal(result.status, 200, result.error);
    assert.equal(result.state.bills[0].vehicleNo, 'UP 123');
    assert.equal((await send(a, command('updateSettings', { factoryName: 'Stale' }), version)).status, 409);
    assert.equal((await send(b, cmd, version)).version, result.version);
    version++;
  }
  const { state } = await a('factory/state');
  assert.equal(new Set(state.bills.map((r) => r.billNumber)).size, 4);
  assert.equal(state.finishedProducts[0].sheetStock, 16);
  assert.equal(state.parties[0].balance, 4360);
  assert.ok((await b('audit-logs')).logs.every((row) => row.user_name === 'Operator'));
});
test('Legacy sessions and staff sign-in are disabled until an owner explicitly assigns the seat', async () => {
  const env = makeEnv(),
    a = client(env),
    b = client(env);
  await a('auth/setup', owner);
  const seat = await a('users', operator);
  await b('auth/login', { identifier: operator.phone, password: pass });
  env.sql.exec("UPDATE users SET role='SALES' WHERE role='OPERATOR'");
  assert.equal((await b('auth/me')).status, 401);
  assert.equal((await b('auth/login', { identifier: operator.phone, password: pass })).status, 403);
  assert.equal((await a('users/' + seat.id, { role: 'OPERATOR', isActive: true }, 'PATCH')).status, 200);
  assert.equal((await b('auth/login', { identifier: operator.phone, password: pass })).status, 200);
});
test('Planning is separate from actual movements and allocations cannot be spent twice', async () => {
  const { forecast } = await import('../src/utils/control.js');
  const { s } = shop();
  for (const kind of ['Opening cash', 'Opening bank']) s.recordCash({ amount: 1000, date, kind, note: 'Carry over' });
  s.planCash({ amount: 2500, kind: 'Payment', date, note: 'Supplier' });
  s.planCash({ amount: 700, kind: 'Collection', date, note: 'Customer' });
  assert.equal(forecast(s.data).gap, 500);
  assert.equal(bookRows(s.data).length, 2);
  assert.ok(briefing(s.data).alerts.some(([t]) => t.includes('Funding gap')));
  s.closePlan(s.data.cashPlan[1].id);
  assert.equal(forecast(s.data).commitments, 0);
});
test('An error in a D1 batch rolls back both the audit receipt and state change', async () => {
  const env = makeEnv(),
    a = client(env);
  await a('auth/setup', owner);
  env.sql.exec("CREATE TRIGGER fail_backup BEFORE INSERT ON factory_backups BEGIN SELECT RAISE(ABORT,'test'); END;");
  const c = command('addExpense', { amount: 50, title: 'Utilities' });
  const post = () => a('factory/state', { command: c, expectedVersion: 1 }, 'PUT');
  assert.equal((await post()).status, 500);
  assert.equal((await a('factory/state')).version, 1);
  env.sql.exec('DROP TRIGGER fail_backup');
  assert.equal((await post()).state.expenses.length, 1);
});

test('A successful password reset revokes sibling codes and existing sessions', async () => {
  const env = makeEnv(),
    a = client(env),
    b = client(env);
  const initial = await a('auth/setup', owner);
  const seat = await a('users', operator);
  const token = (id) => a('users/' + id + '/reset-token', {});
  assert.equal((await token(initial.user.id)).status, 404);
  const first = await token(seat.id),
    second = await token(seat.id);
  assert.equal((await b('auth/login', { identifier: operator.phone, password: pass })).status, 200);
  const redeem = (code) => b('auth/reset-password', { code, newPassword: pass + '-new' });
  const results = await Promise.all([redeem(first.resetCode), redeem(first.resetCode)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  assert.equal((await redeem(second.resetCode)).status, 400);
  assert.equal((await b('auth/me')).status, 401);
  assert.equal((await b('auth/login', { identifier: operator.phone, password: pass + '-new' })).status, 200);
});
