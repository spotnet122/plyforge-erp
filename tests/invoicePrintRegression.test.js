import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FactoryStore } from '../src/services/factoryStore.js';
import { snapshotInvoiceIssuer, resolveInvoiceIssuer, missingInvoiceIssuerFields, invoiceItemType, invoiceItemUnit, invoiceQuantityUnit, invoiceDescription, invoiceCreditSummary } from '../src/utils/invoicePrint.js';

const profileA = {
  factoryName: 'Test Factory A', address: 'Test premises A', stateCode: '09', gstin: '09ABCDE1234F1Z8',
  phone: '9000000000', bankName: 'Test A Bank', accountNo: '123', invoiceTerms: 'Old terms', hsnCode: '4412',
};
const profileB = {
  factoryName: 'Test Factory B', address: 'Test premises B', stateCode: '27', gstin: '27ABCDE1234F1Z8',
  phone: '9000000001', bankName: 'Test B Bank', accountNo: '456', invoiceTerms: 'New terms', hsnCode: '4418',
};

test('invoice issuer copies only document settings and never merges newer profile into historical snapshot', () => {
  const issuer = snapshotInvoiceIssuer({ ...profileA, activeRole: 'OWNER', password: 'Do not store', nextGstNum: 2 });
  assert.equal(issuer.factoryName, profileA.factoryName);
  assert.equal(issuer.accountNo, '123');
  assert.equal(issuer.hsnCode, '4412');
  assert.ok(!Object.hasOwn(issuer, 'password'));
  assert.ok(!Object.hasOwn(issuer, 'nextGstNum'));
  const copy = { ...issuer, address: '' };
  assert.deepEqual(resolveInvoiceIssuer({ issuer: copy }, profileB), { issuer: copy, isLegacyIssuer: false });
  const legacy = resolveInvoiceIssuer({}, profileB);
  assert.equal(legacy.issuer.factoryName, profileB.factoryName);
  assert.equal(legacy.isLegacyIssuer, true);
});

test('GST profile warnings identify missing address, GSTIN and state, and Non-GST does not require GSTIN', () => {
  assert.deepEqual(missingInvoiceIssuerFields(profileA), []);
  assert.deepEqual(missingInvoiceIssuerFields({ ...profileA, gstin: '' }, false), []);
  assert.deepEqual(missingInvoiceIssuerFields({ ...profileA, gstin: '' }), ['15-character GSTIN']);
  assert.deepEqual(missingInvoiceIssuerFields({ ...profileA, stateCode: '27' }), ['matching GSTIN and state code']);
  assert.deepEqual(missingInvoiceIssuerFields({}), ['factory name', 'factory address', 'two-digit factory state code', '15-character GSTIN']);
});

test('printed units follow current and legacy SKU families; mixed documents use neutral piece count', () => {
  const door = { productType: 'Door', name: 'Fancy Oak', qty: 1 };
  const plywood = { specifications: { grade: 'BWP-710' }, name: 'Board', qty: 4 };
  assert.equal(invoiceDescription([door]), 'Door Description & Size');
  assert.equal(invoiceItemType({ specifications: { grade: 'FLUSH-DOOR' } }), 'Door');
  assert.equal(invoiceItemUnit({ name: 'Flush Door' }), 'Door');
  assert.equal(invoiceDescription([plywood]), 'Plywood Description & Size');
  assert.equal(invoiceQuantityUnit([plywood]), 'Sheet');
  assert.equal(invoiceQuantityUnit([door, plywood]), 'Piece');
  assert.equal(invoiceDescription([door, plywood]), 'Product Description & Size');
  assert.equal(invoiceItemUnit({ name: 'Unclassified product' }), 'Piece');
});

test('credit-note print preserves original total, adjustments and actual/pending refunds', () => {
  const invoice = { id: 'inv-a', billType: 'GST', billNumber: 'GST-1', grandTotal: 12980, paidAmount: 9000 };
  const notes = [
    { id: 'cn-a', origBillNumber: 'GST-1', billNumber: 'CN-1', date: '2026-12-22', grandTotal: 4956, appliedToBalance: 3980, refundDue: 976, refundPaid: 0 },
    { id: 'unrelated', origBillNumber: 'GST-2', billNumber: 'CN-2', grandTotal: 100 },
  ];
  const report = invoiceCreditSummary(invoice, notes);
  assert.equal(report.creditTotal, 4956);
  assert.equal(report.entries.length, 1);
  assert.deepEqual(report.entries[0], { number: 'CN-1', date: '2026-12-22', value: 4956, applied: 3980, refundDue: 976, refundPaid: 0, pending: 976 });
  notes[0].refundPaid = 500;
  assert.equal(invoiceCreditSummary(invoice, notes).entries[0].pending, 476);
  assert.equal(invoice.grandTotal, 12980);
  assert.equal(invoiceCreditSummary({ ...notes[0], billType: 'CREDIT_NOTE', refundPaid: 0 }, notes).entries[0].refundPaid, 500);
  const legacy = invoiceCreditSummary(invoice, [{ origBillNumber: 'GST-1', grandTotal: 1, billNumber: 'CN-L' }]);
  assert.equal(legacy.allDetailed, false);
  assert.equal(legacy.entries[0].applied, null);
  assert.equal(legacy.entries[0].pending, null);
});

test('actual invoice and credit note retain issuing profile after Settings changes', () => {
  const store = new FactoryStore(null, { emptyOnInit: true });
  store.updateSettings(profileA);
  store.addFinishedProduct({ name: 'Test panel', grade: 'MR-COM', sheetStock: 10, sqftPerSheet: 10, sizeId: '5x2', minStock: 0 });
  const product = store.data.finishedProducts[0];
  const party = store.addParty({ name: 'Test Customer', phone: '9000000000' });
  const invoice = store.createBill({
    partyId: party.id, billType: 'GST', items: [{ productId: product.id, qty: 2, ratePerSqFt: 100 }],
    paidAmount: 1500, paymentMode: 'Cash',
  });
  assert.equal(invoice.issuer.factoryName, profileA.factoryName);
  store.updateSettings(profileB);
  const saved = store.data.bills.find((bill) => bill.id === invoice.id);
  assert.equal(resolveInvoiceIssuer(saved, store.data.settings).issuer.factoryName, profileA.factoryName);
  assert.equal(resolveInvoiceIssuer(saved, store.data.settings).issuer.gstin, profileA.gstin);
  const note = store.createCreditNoteReturn({ origBillId: invoice.id, returnQtyByProduct: { [product.id]: 1 } });
  assert.equal(note.issuer.factoryName, profileA.factoryName);
  assert.equal(note.issuer.gstin, profileA.gstin);
  const credit = invoiceCreditSummary(saved, store.data.creditNotes);
  assert.equal(credit.entries[0].applied, 860);
  assert.equal(credit.entries[0].pending, 320);
});

test('new invoice from an existing quote uses current issuer; the saved quote remains unchanged', () => {
  const store = new FactoryStore(null, { emptyOnInit: true });
  store.updateSettings(profileA);
  store.addFinishedProduct({ name: 'Test door', grade: 'DOOR', doorType: 'Flush', sheetStock: 3, sqftPerSheet: 21, sizeId: '7x3', minStock: 0 });
  const product = store.data.finishedProducts[0];
  const party = store.addParty({ name: 'Test Customer', phone: '9000000000' });
  const quote = store.createQuotation({ partyId: party.id, items: [{ productId: product.id, qty: 1, ratePerSqFt: 100 }] });
  assert.equal(quote.issuer.factoryName, profileA.factoryName);
  assert.equal(invoiceItemUnit(quote.items[0]), 'Door');
  store.updateSettings(profileB);
  const invoice = store.convertQuotationToBill(quote.id, 'GST');
  assert.equal(invoice.issuer.factoryName, profileB.factoryName);
  assert.equal(store.data.quotations.find((row) => row.id === quote.id).issuer.factoryName, profileA.factoryName);
  const backup = store.exportBackupJSON();
  const restored = new FactoryStore(null, { emptyOnInit: true });
  restored.importBackupJSON(backup);
  assert.equal(restored.data.bills.find((row) => row.id === invoice.id).issuer.factoryName, profileB.factoryName);
  assert.equal(restored.data.quotations.find((row) => row.id === quote.id).issuer.factoryName, profileA.factoryName);
});
