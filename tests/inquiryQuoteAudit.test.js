import assert from 'node:assert/strict';
import test from 'node:test';
import { blankDocumentDraft, findInquirySku, inquiryReference } from '../src/utils/inquiryDraft.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { FactoryStore } from '../src/services/factoryStore.js';
import { makeEnv, client } from './localD1.js';

test('inquiry draft resets date, fees, prior items, tax, payment, transport and stale selection', () => {
  const blank = blankDocumentDraft({ date: '2026-12-22', defaultGstRate: 18 });
  assert.equal(blank.date, '2026-12-22');
  assert.equal(blank.loadingCharges, '0');
  assert.equal(blank.freightCharges, '0');
  assert.equal(blank.paidAmount, '');
  assert.equal(blank.paymentMode, 'Credit');
  assert.equal(blank.vehicleNo, '');
  assert.equal(blank.lrNumber, '');
  assert.equal(blank.ewayBill, '');
  assert.equal(blank.selectedProdId, '');
  assert.equal(blank.draftSheets, '');
  assert.equal(blank.draftRate, '');
  assert.equal(blank.draftDisc, '0');
  assert.equal(blank.taxMode, 'INTRA');
  assert.equal(blank.freeGoodsReason, '');
  assert.deepEqual(blank.items, []);
});

test('inquiry matches one exact family, dimensions and thickness or requires manual choice', () => {
  const products = SEED_FACTORY_DATA.finishedProducts;
  const matched = findInquirySku({ product: 'Commercial Plywood (MR)', size: '8 × 4 · 18mm' }, products);
  assert.equal(matched.id, 'fp5');
  assert.equal(blankDocumentDraft({ product: matched }).selectedProdId, 'fp5');
  assert.equal(findInquirySku({ product: 'Marine Plywood (BWP)', size: '8x4' }, products), null);
  assert.equal(findInquirySku({ product: 'Commercial Plywood (MR)', size: '8x4 · 19mm' }, products), null);
  assert.equal(findInquirySku({ product: 'Plywood / Flush Door', size: '7x3 · 30mm' }, products), null);
  assert.equal(findInquirySku({ product: 'Unknown material', size: '8x4' }, products), null);
  assert.equal(findInquirySku({ product: 'Commercial Plywood (MR)', size: 'custom' }, products), null);
  assert.equal(findInquirySku({ product: 'Flush Doors', size: '7x3 · 30mm' }, products).id, 'fp8');
});

test('display legacy inquiry references compactly; manual sequences are unique and readable', () => {
  const raw = 'INQ-S-19d9f584-aca2-4d8a-bc72-e77829e71ee2';
  const old = { id: 'legacy', number: raw };
  assert.match(inquiryReference(old), /^INQ-L-[A-Z0-9]{7}$/);
  assert.equal(inquiryReference(old), inquiryReference({ ...old, status: 'QUOTED' }));
  assert.notEqual(inquiryReference(old), raw);
  assert.equal(inquiryReference({ number: 'INQ-101' }), 'INQ-101');
  assert.equal(inquiryReference({ number: 'INQ-S-15' }), 'INQ-S-15');
  const store = new FactoryStore(null);
  const first = store.addInquiry({ name: 'Synthetic inquiry 1', phone: '9000000551' });
  const second = store.addInquiry({ name: 'Synthetic inquiry 2', phone: '9000000552' });
  assert.match(first.number, /^INQ-S-\d+$/);
  assert.notEqual(first.number, second.number);
});

test('inquiry-linked quote validates customer, avoids duplicate and only links on successful save', () => {
  const store = new FactoryStore(null);
  const party = store.getState().parties[0];
  const other = store.getState().parties[1];
  const product = store.getState().finishedProducts[0];
  const inquiry = store.addInquiry({ name: party.name, phone: party.phone, qty: 4 });
  const payload = {
    sourceInquiryId: inquiry.id, partyId: party.id,
    items: [{ productId: product.id, qty: 4, ratePerSqFt: 75 }],
  };
  const before = store.exportBackupJSON();
  assert.throws(() => store.createQuotation({ ...payload, partyId: other.id }), /different customer/);
  assert.throws(() => store.createQuotation({ ...payload, items: [] }), /at least one product/);
  assert.throws(() => store.updateInquiryStatus(inquiry.id, 'QUOTED'), /linked quotation/);
  assert.equal(store.exportBackupJSON(), before);
  const quote = store.createQuotation(payload);
  const savedInquiry = store.getState().inquiries.find((x) => x.id === inquiry.id);
  assert.equal(quote.sourceInquiryId, inquiry.id);
  assert.equal(savedInquiry.status, 'QUOTED');
  assert.equal(savedInquiry.quotationId, quote.id);
  assert.equal(savedInquiry.quotationNumber, quote.billNumber);
  const after = store.exportBackupJSON();
  assert.throws(() => store.createQuotation(payload), /already has a quotation/);
  assert.equal(store.exportBackupJSON(), after);
});

test('public inquiry links to quote in worker state and inquiry table in one save', async () => {
  const env = makeEnv();
  const api = client(env);
  const response = await api('auth/setup', {
    name: 'Fixture Owner', phone: '9000000001', password: crypto.randomUUID(), setupKey: env.SETUP_TOKEN,
  });
  assert.equal(response.status, 201);
  const run = async (name, arg) => {
    const { version } = await api('factory/state');
    return api('factory/state', { expectedVersion: version, command: { name, args: [arg], id: crypto.randomUUID() } }, 'PUT');
  };
  assert.equal((await run('addParty', { name: 'Fixture Customer', phone: '9000000008' })).status, 200);
  assert.equal((await run('addFinishedProduct', { name: 'Fixture Ply', sizeId: '8x4', thickness: '18mm', sheetStock: 5, grade: 'MR-COM', ratePerSqFt: 90 })).status, 200);
  const publicResult = await api('public/inquiries', { name: 'Fixture Customer', phone: '9000000008', product: 'Commercial Plywood', size: '8x4 18mm', qty: 4 });
  assert.equal(publicResult.status, 201);
  const state = (await api('factory/state')).state;
  const inquiry = state.inquiries.find((item) => item.number === publicResult.inquiry.number);
  const party = state.parties[0];
  const product = state.finishedProducts[0];
  assert.equal(inquiry.status, 'NEW');
  const invalid = await run('createQuotation', { sourceInquiryId: inquiry.id, partyId: party.id, items: [] });
  assert.notEqual(invalid.status, 200);
  assert.equal((await api('factory/state')).state.inquiries.find((item) => item.id === inquiry.id).status, 'NEW');
  const valid = await run('createQuotation', { sourceInquiryId: inquiry.id, partyId: party.id, items: [{ productId: product.id, qty: 4, ratePerSqFt: 90 }] });
  assert.equal(valid.status, 200, JSON.stringify(valid));
  const saved = (await api('factory/state')).state;
  const quote = saved.quotations.find((item) => item.sourceInquiryId === inquiry.id);
  const linked = saved.inquiries.find((item) => item.id === inquiry.id);
  assert.equal(linked.status, 'QUOTED');
  assert.equal(linked.quotationId, quote.id);
  assert.equal(env.sql.prepare('SELECT status FROM inquiries WHERE id=?').get(inquiry.id).status, 'QUOTED');
  env.sql.close();
});
