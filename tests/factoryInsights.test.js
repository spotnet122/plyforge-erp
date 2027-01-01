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

test('pressUsageRounds feed press scale, raw burn days-left, Door vs Ply mix and operating profit bridge', async () => {
  const { FactoryStore } = await import('../src/services/factoryStore.js');
  const { createEmptyFactoryData } = await import('../src/data/emptyFactoryData.js');
  const { formatDailyCEOBrief } = await import('../src/utils/ceoIntelligence.js');
  const store = new FactoryStore(null);
  store.importBackupJSON(JSON.stringify(createEmptyFactoryData()));
  store.addRawMaterial({ name: 'Resin Liquid', category: 'Glue / Chemical', unit: 'Ltr', stockQty: 20, minQty: 0, avgCost: 100 });
  const raw = store.getState().rawMaterials[0];
  store.addFinishedProduct({ name: 'Flush Door Teak', category: 'Flush Door', grade: 'Door', thickness: '32mm', sizeId: '7x3', sheetStock: 0, minStock: 0, ratePerSqFt: 120, prodCostPerSqFt: 70 });
  const door = store.getState().finishedProducts[0];
  store.addContractor({ name: 'Vijay Contractor', phone: '9876500001', ratePerSheet: 150 });
  const ctr = store.getState().contractors[0];
  const job = store.issueContractJob({
    contractorId: ctr.id,
    date: '2026-12-20',
    process: 'DIRECT',
    materials: [{ rawId: raw.id, qty: 15 }],
  });
  store.receiveContractJob({
    jobId: job.id,
    outputs: [{ productId: door.id, goodQty: 10, rejectedQty: 0 }],
    rawWaste: [{ rawId: raw.id, qty: 3 }],
    rawUsed: { [raw.id]: 12 },
    pressUsageRounds: [
      { machine: 'Press 1', start: '2026-12-20T09:00', end: '2026-12-20T10:00' },
      { machine: 'Press 1', start: '2026-12-20T11:00', end: '2026-12-20T11:30' },
    ],
  });
  store.approveContractJob(job.id, { reviewReason: 'Verified' });
  const report = analyzeFactory(store.getState(), '2026-12-25');
  assert.equal(report.growth.pressScale.rounds, 2);
  assert.equal(report.growth.pressScale.totalMinutes, 90);
  assert.equal(report.growth.pressScale.totalHours, 1.5);
  assert.equal(report.growth.pressScale.avgMinutesPerRound, 45);
  assert.equal(report.growth.pressScale.avgSheetsPerRound, 5);
  assert.equal(report.growth.pressScale.doorGoodQty, 10);
  const burn = report.growth.rawBurn.find((r) => r.id === raw.id);
  assert.equal(burn.stockQty, 5);
  assert.equal(burn.avgDailyUsed, 0.5);
  assert.equal(burn.daysLeft, 10);
  assert.equal(burn.wastePct, 20);
  assert.equal(burn.status, 'LOW');
  assert.ok(report.findings.some((f) => f.title.includes('will last ~10 days')));
  const brief = formatDailyCEOBrief(store.getState(), '2026-12-25');
  assert.ok(brief.includes('Press Scale: 2 round(s), 1.5h'));
  assert.ok(brief.includes('Raw Low-Runway: Resin Liquid ~10d'));
});
