import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

let storage;
let store;
let invoice;

beforeEach(() => {
  storage = {
    raw: JSON.stringify(SEED_FACTORY_DATA),
    writes: 0,
    getItem() { return this.raw; },
    setItem(_key, value) { this.raw = value; this.writes += 1; },
  };
  store = new FactoryStore(() => storage);
  const state = structuredClone(store.getState());
  state.finishedProducts[0].sheetStock = 5;
  store.importBackupJSON(JSON.stringify(state));
  storage.writes = 0;
  invoice = {
    billType: 'GST',
    partyId: state.parties[0].id,
    partyName: state.parties[0].name,
    items: [{ productId: state.finishedProducts[0].id, qty: 3, ratePerSqFt: 1 }],
    grandTotal: 100,
    paidAmount: 0,
  };
});

test('billing checks the total for repeated product lines before changing stock or numbers', () => {
  const before = store.exportBackupJSON();
  assert.throws(() => store.createBill({
    ...invoice,
    items: [...invoice.items, { ...invoice.items[0] }],
  }), /needs 6 sheets/);
  assert.equal(store.exportBackupJSON(), before);
  assert.equal(storage.writes, 0);
});

test('a valid invoice deducts stock and records the bill in one save', () => {
  const bill = store.createBill(invoice);
  assert.equal(store.getState().finishedProducts[0].sheetStock, 2);
  assert.equal(store.getState().bills[0].id, bill.id);
  assert.equal(storage.writes, 1);
});

test('quotation conversion changes the quotation, invoice, and stock in one save', () => {
  const quote = store.createQuotation({
    ...invoice, billType: 'QUOTE', subTaxable: 100, taxMode: 'INTRA',
  });
  storage.writes = 0;
  const bill = store.convertQuotationToBill(quote.id);
  assert.equal(storage.writes, 1);
  assert.equal(store.getState().finishedProducts[0].sheetStock, 2);
  assert.equal(store.getState().quotations[0].convertedBillNo, bill.billNumber);
  assert.equal(store.getState().quotations[0].status, 'CONVERTED');
});

test('failed quotation conversion leaves the quotation open and stock intact', () => {
  const quote = store.createQuotation({
    ...invoice, billType: 'QUOTE', subTaxable: 100, taxMode: 'INTRA',
    items: [{ ...invoice.items[0], qty: 6 }],
  });
  const before = store.exportBackupJSON();
  storage.writes = 0;
  assert.throws(() => store.convertQuotationToBill(quote.id), /needs 6 sheets/);
  assert.equal(store.exportBackupJSON(), before);
  assert.equal(storage.writes, 0);
});

test('returns cannot exceed sold sheets, and voiding restores only remaining dispatch', () => {
  const productId = invoice.items[0].productId;
  const bill = store.createBill({
    ...invoice,
    items: [{ ...invoice.items[0], qty: 5, sqftPerSheet: 32, ratePerSqFt: 1 }],
  });
  store.createCreditNoteReturn({
    origBillId: bill.id,
    returnQtyByProduct: { [productId]: 3 },
  });
  assert.equal(store.getState().finishedProducts[0].sheetStock, 3);
  const before = store.exportBackupJSON();
  assert.throws(() => store.createCreditNoteReturn({
    origBillId: bill.id,
    returnQtyByProduct: { [productId]: 3 },
  }), /exceeds/);
  assert.equal(store.exportBackupJSON(), before);
  store.voidBill(bill.id,'Wrong party');
  assert.equal(store.getState().finishedProducts[0].sheetStock, 5);
});

test('paid returns create an explicit customer refund balance', () => {
  const productId = invoice.items[0].productId;
  const bill = store.createBill({ ...invoice, items: [{ ...invoice.items[0], qty: 2, sqftPerSheet: 32, ratePerSqFt: 1 }], grandTotal: 76, paidAmount: 76 });
  const note = store.createCreditNoteReturn({ origBillId: bill.id, returnQtyByProduct: { [productId]: 1 } });
  assert.equal(note.refundDue, 38);
  assert.equal(note.appliedToBalance, 0);
  assert.throws(() => store.payCustomerRefund({ creditNoteId: note.id, amount: 39 }), /exceeds/);
  store.payCustomerRefund({ creditNoteId: note.id, amount: 38 });
  assert.equal(store.getState().creditNotes[0].refundPaid, 38);
  assert.equal(store.getState().customerRefunds[0].amount, 38);
  assert.throws(() => store.voidBill(bill.id), /paid invoice/);
});

test('customer and invoice payments cannot silently exceed dues', () => {
  const party = store.getState().parties[0];
  assert.throws(() => store.receivePartyPayment({ partyId: party.id, amount: party.balance + 1 }), /exceeds/);
  const bill = store.createBill(invoice);
  assert.throws(() => store.collectBillDue({ billId: bill.id, amount: 999 }), /exceeds/);
});

test('voided credit notes are ignored in returns, voidBill, invoiceCreditSummary, and extra charges round cleanly', async () => {
  const { invoiceCreditSummary } = await import('../src/utils/invoicePrint.js');
  const productId = invoice.items[0].productId;
  const bill = store.createBill({
    ...invoice,
    loadingCharges: 100.555,
    freightCharges: 49.444,
    items: [{ ...invoice.items[0], qty: 2, sqftPerSheet: 32, ratePerSqFt: 1 }],
  });
  assert.equal(bill.loadingCharges, 100.56);
  assert.equal(bill.freightCharges, 49.44);
  const cn = store.createCreditNoteReturn({ origBillId: bill.id, returnQtyByProduct: { [productId]: 1 } });
  // Mark credit note as VOID (e.g. legacy/audited voided CN) and verify it is ignored everywhere
  const raw = JSON.parse(store.exportBackupJSON());
  raw.creditNotes = raw.creditNotes.map((n) => (n.id === cn.id ? { ...n, status: 'VOID' } : n));
  store.importBackupJSON(JSON.stringify(raw));
  const summary = invoiceCreditSummary(bill, store.getState().creditNotes);
  assert.equal(summary.creditTotal, 0);
  assert.equal(summary.entries.length, 0);
  const stockBeforeVoid = store.getState().finishedProducts[0].sheetStock;
  store.voidBill(bill.id, 'Cancel after voided CN');
  assert.equal(store.getState().finishedProducts[0].sheetStock, stockBeforeVoid + 2);
});
