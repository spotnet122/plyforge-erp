import assert from 'node:assert/strict';
import test from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';

test('public inquiries validate 10-digit mobile and convert to quoted status', () => {
  const store = new FactoryStore(null);
  assert.throws(() => store.addInquiry({ name: 'Test', phone: '12345' }));
  const inq = store.addInquiry({
    name: 'Vikram Timber',
    phone: '9876501234',
    city: 'Lucknow',
    product: 'Marine Plywood',
    size: '8x4 19mm',
    qty: 80,
  });
  assert.match(inq.number, /^INQ-/);
  assert.equal(inq.status, 'NEW');
  assert.throws(() => store.updateInquiryStatus(inq.id, 'QUOTED'), /linked quotation/);
  const customer = store.addParty({ name: inq.name, phone: inq.phone, city: inq.city });
  const product = store.getState().finishedProducts[0];
  const quote = store.createQuotation({
    sourceInquiryId: inq.id, partyId: customer.id,
    items: [{ productId: product.id, qty: inq.qty, ratePerSqFt: 85 }],
  });
  assert.equal(store.getState().inquiries[0].status, 'QUOTED');
  assert.equal(store.getState().inquiries[0].quotationId, quote.id);
  assert.equal(quote.sourceInquiryId, inq.id);
});

test('purchase order partial delivery and rejected purchase goods keep stock and payable accurate', () => {
  const store = new FactoryStore(null);
  const raw = store.getState().rawMaterials[0];
  const sup = store.getState().suppliers[0];
  const initialStock = raw.stockQty;
  const initialPayable = sup.payableBalance;

  const po = store.createPurchaseOrder({
    supplierId: sup.id,
    items: [{ rawId: raw.id, qty: 100, rate: 250 }],
  });
  const grn = store.inwardRawMaterial({
    id: raw.id,
    addQty: 40,
    rejectedQty: 10,
    rejectReason: 'High moisture',
    unitCost: 250,
    paidNow: 0,
    purchaseOrderId: po.id,
    expectedReceived: 0,
  });

  assert.equal(grn.qty, 40);
  assert.equal(grn.rejectedQty, 10);
  const updatedRaw = store.getState().rawMaterials.find((r) => r.id === raw.id);
  const updatedSup = store.getState().suppliers.find((s) => s.id === sup.id);
  const updatedPo = store.getState().purchaseOrders.find((p) => p.id === po.id);
  assert.equal(updatedRaw.stockQty, initialStock + 40);
  assert.equal(updatedSup.payableBalance, initialPayable + 40 * 250);
  assert.equal(updatedPo.items[0].receivedQty, 40);
  assert.equal(updatedPo.items[0].rejectedQty, 10);
});

test('contractor advance and deduction ledger records entries and startEmptyFactory clears them', () => {
  const store = new FactoryStore(null);
  const contractor = store.getState().contractors[0];
  const adv = store.recordContractorAdjustment({
    contractorId: contractor.id,
    type: 'ADVANCE',
    amount: 2000,
    note: 'Festival advance',
  });
  assert.equal(adv.amount, 2000);
  assert.equal(adv.type, 'ADVANCE');

  store.startEmptyFactory();
  assert.deepEqual(store.getState().inquiries, []);
  assert.deepEqual(store.getState().purchaseOrders, []);
  assert.deepEqual(store.getState().contractorAdvances, []);
});
