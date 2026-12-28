import test from 'node:test';
import assert from 'node:assert/strict';
import { FactoryStore } from '../src/services/factoryStore.js';
import { makeEnv, client } from './localD1.js';

function setup(store) {
  store.addFinishedProduct({ name: 'Test door', grade: 'DOOR', doorType: 'Flush', sheetStock: 20, sqftPerSheet: 21, sizeId: '7x3' });
  const party = store.addParty({ name: 'Test buyer', phone: '9876543210' });
  return { partyId: party.id, items: [{ productId: store.data.finishedProducts[0].id, qty: 1, ratePerSqFt: 100 }] };
}
const create = (store, input, billType, qty = 1) =>
  store.createBill({ ...input, billType, items: [{ ...input.items[0], qty }] });

test('old JSON restores and counter edits cannot reissue GST or Non-GST numbers', () => {
  const storage = { raw: null, getItem() { return this.raw; }, setItem(_, value) { this.raw = value; } };
  let s = new FactoryStore(() => storage, { emptyOnInit: true });
  const input = setup(s), old = s.exportBackupJSON();
  const gst = create(s, input, 'GST'), non = create(s, input, 'NON_GST');
  assert.equal(gst.billNumber, 'GST-1');
  assert.equal(non.billNumber, 'NG-1');
  assert.equal(gst.grandTotal, 2478);
  s.importBackupJSON(old);
  assert.equal(s.data.bills.length, 0);
  s = new FactoryStore(() => storage, { emptyOnInit: true });
  s.updateSettings({ nextGstNum: 1, nextNonGstNum: 1 });
  assert.equal(s.data.settings.nextGstNum, 2);
  const second = create(s, input, 'GST', 2);
  assert.equal(second.billNumber, 'GST-2');
  assert.equal(second.grandTotal, 4956);
  assert.notEqual(second.id, gst.id);
  assert.equal(create(s, input, 'NON_GST').billNumber, 'NG-2');
  s.importBackupJSON(old);
  assert.equal(create(s, input, 'GST').billNumber, 'GST-3');
  assert.equal(create(s, input, 'NON_GST').billNumber, 'NG-3');
});

test('void, empty-factory reset and switching prefixes cannot reuse issued numbers', () => {
  const s = new FactoryStore(null, { emptyOnInit: true }), input = setup(s);
  const old = s.exportBackupJSON(), first = create(s, input, 'GST');
  s.voidBill(first.id, 'Test void');
  s.updateSettings({ gstPrefix: 'ALT-', nextGstNum: 1 });
  assert.equal(create(s, input, 'GST').billNumber, 'ALT-1');
  s.startEmptyFactory();
  s.importBackupJSON(old);
  assert.equal(create(s, input, 'GST').billNumber, 'GST-2');
  s.updateSettings({ gstPrefix: 'alt-', nextGstNum: 1 });
  assert.equal(create(s, input, 'GST').billNumber, 'alt-2');
});

test('conflicting imported invoice numbers fail atomically, even after a restore', () => {
  const s = new FactoryStore(null, { emptyOnInit: true }), input = setup(s);
  const old = s.exportBackupJSON(), first = create(s, input, 'GST');
  const backup = JSON.parse(s.exportBackupJSON());
  s.importBackupJSON(old);
  const current = s.exportBackupJSON();
  backup.bills[0].id = 'different-invoice';
  delete backup.invoiceNumberHistory;
  assert.throws(() => s.importBackupJSON(JSON.stringify(backup)), /different invoice/);
  assert.equal(s.exportBackupJSON(), current);
  assert.equal(s.data.invoiceNumberHistory.find(row => row.billNumber === first.billNumber).billId, first.id);
});

test('authenticated worker preserves issuance history during cloud restore and JSON restore', async () => {
  const env = makeEnv(), a = client(env);
  assert.equal((await a('auth/setup', {name:'Test owner', phone:'9876543201', password:'GoodPassword#1', setupKey:env.SETUP_TOKEN})).status, 201);
  const fixture = new FactoryStore(null, { emptyOnInit: true }), input = setup(fixture);
  env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(fixture.exportBackupJSON());
  let state = await a('factory/state');
  const original = JSON.stringify(state.state);
  const backup = await a('backups', {});
  assert.equal(backup.status, 201, backup.error);
  const send = async (name, args) => {
    const result = await a('factory/state', {command:{name,args,id:crypto.randomUUID()},expectedVersion:state.version}, 'PUT');
    assert.equal(result.status, 200, result.error);
    state = result;
    return result;
  };
  const bill = (billType, qty=1) => send('createBill', [{...input, billType, items:[{...input.items[0],qty}]}]);
  await bill('GST'); await bill('NON_GST');
  assert.equal(state.state.bills[0].billNumber, 'NG-1');
  const first = state.state.bills.find(x => x.billType === 'GST');
  state = await a('backups/restore', { backupId:backup.id, expectedVersion:state.version });
  assert.equal(state.status, 200, state.error);
  assert.equal(state.state.bills.length, 0);
  assert.equal(state.state.settings.nextGstNum, 2);
  state = await a('factory/state');
  assert.equal(state.state.invoiceNumberHistory.length, 2);
  await bill('GST',2);
  assert.equal(state.state.bills[0].billNumber,'GST-2');
  assert.equal(state.state.bills[0].grandTotal,4956);
  assert.notEqual(state.state.bills[0].id, first.id);
  await send('importBackupJSON',[original]);
  await bill('NON_GST');
  assert.equal(state.state.bills[0].billNumber,'NG-2');
  await bill('GST',2);
  assert.equal(state.state.bills[0].billNumber,'GST-3');
  assert.equal((await a('factory/state')).state.invoiceNumberHistory.length,5);
  env.sql.close();
});

test('quotation and credit note numbers cannot be reused after backup restore or counter reset', () => {
  const s = new FactoryStore(null, { emptyOnInit: true }), input = setup(s);
  const old = s.exportBackupJSON();
  const q1 = s.createQuotation(input);
  assert.equal(q1.billNumber, 'QT-1');
  const b1 = create(s, input, 'GST');
  const cn1 = s.createCreditNoteReturn({ origBillId: b1.id, returnQtyByProduct: { [input.items[0].productId]: 1 } });
  assert.equal(cn1.billNumber, 'CN-1');
  s.importBackupJSON(old);
  s.updateSettings({ nextQuoteNum: 1, nextCnNum: 1 });
  assert.equal(s.data.settings.nextQuoteNum, 2);
  assert.equal(s.data.settings.nextCnNum, 2);
  const q2 = s.createQuotation(input);
  assert.equal(q2.billNumber, 'QT-2');
  const b2 = create(s, input, 'GST');
  const cn2 = s.createCreditNoteReturn({ origBillId: b2.id, returnQtyByProduct: { [input.items[0].productId]: 1 } });
  assert.equal(cn2.billNumber, 'CN-2');
  assert.equal(s.data.quoteNumberHistory.length, 2);
  assert.equal(s.data.creditNoteNumberHistory.length, 2);
});
