import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { analyzeFactory } from '../src/utils/factoryInsights.js';

test('rule-based advisor cites records and does not mutate factory data', () => {
  const data = structuredClone(SEED_FACTORY_DATA);
  const before = JSON.stringify(data);
  const result = analyzeFactory(data);
  assert.ok(result.findings.some((item) => item.ref === 'demo-job-received' || item.ref === 'JOB-DEMO-3'));
  assert.ok(result.findings.some((item) => item.area === 'Stock'));
  assert.ok(result.findings.some((item) => item.area === 'Purchase'));
  assert.ok(result.products.length > 0);
  assert.equal(JSON.stringify(data), before);
});

test('aged contractor and delivery records trigger actionable alerts', () => {
  const data = structuredClone(SEED_FACTORY_DATA);
  const oldDate = '2026-11-01';
  data.contractJobs.find((item) => item.status === 'ISSUED').date = oldDate;
  data.bills.find((item) => item.id === 'b-102').shipments[0].date = oldDate;
  const report = analyzeFactory(data, '2026-12-13');
  assert.ok(report.findings.some((item) => item.title.includes('awaiting receipt')));
  assert.ok(report.findings.some((item) => item.title.includes('no delivery confirmation')));
});

test('PO receipt tracks broughtBy, poVariance and feeds growth alerts', async () => {
  const { FactoryStore } = await import('../src/services/factoryStore.js');
  const store = new FactoryStore(null);
  const raw = store.getState().rawMaterials[0];
  const sup = store.getState().suppliers[0];
  const po = store.createPurchaseOrder({
    supplierId: sup.id,
    date: '2026-12-01',
    items: [{ rawId: raw.id, qty: 100, rate: 50 }],
  });
  const grn = store.inwardRawMaterial({
    id: raw.id,
    addQty: 80,
    unitCost: 60,
    freight: 0,
    vehicleNo: 'up32ab1234',
    broughtBy: 'Ramesh Driver',
    date: '2026-12-02',
    purchaseOrderId: po.id,
    expectedReceived: 0,
  });
  assert.equal(grn.broughtBy, 'Ramesh Driver');
  assert.equal(grn.poVariance.rateDiff, 10);
  assert.equal(grn.poVariance.valueDiff, 800);
  assert.equal(grn.poVariance.pendingAfter, 20);
  store.updateSettings({ trackContractorInternals: true });
  assert.equal(store.getState().settings.trackContractorInternals, true);
  const report = analyzeFactory(store.getState(), '2026-12-10');
  assert.equal(report.growth.poVariances.length, 1);
  assert.ok(report.findings.some((f) => f.title.includes('Bill rate higher than PO')));
  assert.ok(report.findings.some((f) => f.title.includes('Short delivery vs PO')));
});
