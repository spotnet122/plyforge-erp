import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore, operations } from '../src/services/factoryStore.js';
import { apiClient } from '../src/services/apiClient.js';
import { connect } from '../src/services/connect.js';
import { productionOutput } from '../src/utils/factoryCEO.js';
import { invoiceBeforeTax, salesBreakdown } from '../src/utils/finance.js';
import { activityDetail, backupName, draftDescription, entryName } from '../src/utils/recordMessages.js';

for (const [action, collection] of [
  ['addParty', 'parties'],
  ['addSupplier', 'suppliers'],
  ['addContractor', 'contractors'],
]) {
  test(action + ' validates and deduplicates mobile numbers in its register', () => {
    const store = new FactoryStore(null, { emptyOnInit: true });
    const add = (phone) => store[action]({ name: 'Test', phone, ratePerSheet: 50 });
    for (const phone of ['0000000000', '9999999999', '1234567890', '123', '98xx76543210']) {
      assert.throws(() => add(phone), /valid 10-digit/);
    }
    add('+91 98765-43210');
    assert.throws(() => add('9876543210'), /already registered/);
    const rows = store.getState()[collection];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].phone, '9876543210');
  });
}

test('quotation reference survives order conversion and remains independent from the invoice', () => {
  const store = new FactoryStore();
  const { finishedProducts, parties } = store.getState();
  const quote = store.createQuotation({
    partyId: parties[0].id,
    items: [{ productId: finishedProducts[0].id, qty: 1, ratePerSqFt: 100 }],
    loadingCharges: 500,
  });
  const order = store.createSalesOrderFromQuote(quote.id);
  const bill = store.convertSalesOrderToBill(order.id);
  const saved = store.getState().salesOrders.find((row) => row.id === order.id);
  assert.equal(saved.quoteId, quote.id);
  assert.equal(saved.quoteNumber, quote.billNumber);
  assert.equal(saved.billNumber, bill.billNumber);
  assert.notEqual(saved.billNumber, saved.quoteNumber);
});

test('sales show charges once and subtract only returns for active invoices', () => {
  const legacy = { billNumber: 'INV1', subTaxable: 6400, loadingCharges: 350, freightCharges: 150 };
  const current = { ...legacy, taxBase: 6900 };
  assert.equal(invoiceBeforeTax(legacy), 6900);
  assert.equal(invoiceBeforeTax({ ...legacy, subTaxable: undefined, items: [{ taxable: 6400 }] }), 6900);
  const notes = [
    { origBillNumber: 'INV1', subTaxable: 3200 },
    { origBillNumber: 'VOID', subTaxable: 1000 },
  ];
  for (const bill of [legacy, current]) {
    const bills = [bill, { billNumber: 'VOID', status: 'VOID', taxBase: 5000 }];
    assert.deepEqual(salesBreakdown(bills, notes), { goods: 3200, charges: 500, total: 3700 });
    const last = { origBillNumber: 'INV1', subTaxable: 3700, returnedCharges: 500 };
    assert.deepEqual(salesBreakdown(bills, [...notes, last]), { goods: 0, charges: 0, total: 0 });
  }
});

test('press and contractor output never count a linked press run twice', () => {
  const date = '2026-12-22';
  const batch = { date, productId: 'p', aGradeSheets: 2 };
  const job = {
    id: 'a',
    approvedOn: date,
    status: 'SETTLED',
    pressRuns: [{ id: 'run', date }],
    outputs: [{ productId: 'p', goodQty: 2 }],
  };
  const data = {
    productionBatches: [batch, { ...batch, pressRunId: 'run' }, { ...batch, date: '2026-12-21' }],
    contractJobs: [job, { ...job, id: 'b', status: 'RECEIVED', pressRuns: [] }],
  };
  const { press, contractor, accepted, pending } = productionOutput(data, date);
  assert.deepEqual({ press, contractor, accepted, pending }, { press: 2, contractor: 2, accepted: 4, pending: 2 });
  assert.equal(productionOutput(data).accepted, 6);
});

test('every pending operation has a readable label and recovery never displays a backup payload', () => {
  for (const op of operations) assert.notEqual(entryName(op), 'Factory entry', op);
  assert.equal(draftDescription({ name: 'addExpense', args: [{ amount: 2500 }] }), 'New expense · ₹2,500');
  assert.equal(draftDescription({ name: 'importBackupJSON', args: ['PRIVATE'] }), 'Restore from a backup file');
  assert.equal(activityDetail({ action: 'importBackupJSON', summary: 'PRIVATE' }, []), '');
  assert.equal(backupName('pre-row-upgrade checkpoint'), 'Before app update');
  assert.equal(entryName('UNKNOWN_INTERNAL_ACTION'), 'Factory entry');
});

test('request failures keep actionable quantity errors and hide diagnostics', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch');
  for (const [status, error, expected] of [
    [503, 'Database not ready. Verify D1 migrations.', /temporarily unavailable/],
    [400, 'SQLITE_ERROR', /could not confirm/],
    [400, 'D1_ERROR: bad record', /could not confirm/],
    [400, 'Single record exceeds database row limit.', /too large/],
    [400, 'Receipt exceeds the open purchase order quantity.', /Receipt exceeds/],
  ]) {
    mock.mock.mockImplementation(async () => Response.json({ error }, { status }));
    await assert.rejects(apiClient.getFactoryState(), expected);
  }
  mock.mock.mockImplementation(async () => new Response('<html>Not available</html>', { status: 200 }));
  await assert.rejects(apiClient.getFactoryState(), /could not confirm/);
  mock.mock.mockImplementation(async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(apiClient.getFactoryState(), /internet connection/);
});

test('a failed save stays pending until a successful retry, without exposing storage terms', async (t) => {
  const key = 'plyforge.pending.test.one';
  const row = { command: { id: 'one', name: 'addExpense', args: [{ amount: 50 }] }, expectedVersion: 1 };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = {
    [key]: JSON.stringify(row),
    getItem(k) {
      return this[k];
    },
    removeItem(k) {
      delete this[k];
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  let count = 0;
  t.mock.method(apiClient, 'saveFactoryState', async (payload) => {
    assert.deepEqual(payload, { ...row, inquiryRevision: 0, stateProjection: '' });
    if (++count === 1) throw Error('Please reconnect.');
    return { state: new FactoryStore().getState(), version: 2 };
  });
  const notifications = [];
  const disconnect = connect({ id: 'test' }, (state) => notifications.push(state));
  t.after(disconnect);
  await notifications.at(-1).retry();
  assert.equal(notifications.at(-1).failed, true);
  assert.ok(storage[key]);
  await notifications.at(-1).retry();
  assert.equal(notifications.at(-1), null);
  assert.equal(storage[key], undefined);
  assert.equal(notifications.filter((s) => s?.message === 'Saving changes…').length, 2);
  assert.doesNotMatch(notifications.map((s) => s?.message).join(' '), /D1|JSON|server|database/i);
});
