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

test('profitBridge excludes job-linked overhead and uses gross wages; productMix ignores uncosted revenue; rawBurn bounds asOf and avoids early rounding', async () => {
  const { FactoryStore } = await import('../src/services/factoryStore.js');
  const { createEmptyFactoryData } = await import('../src/data/emptyFactoryData.js');
  const { todayISO } = await import('../src/utils/plywoodMath.js');
  const today = todayISO();
  const futureDate = new Date(Date.parse(`${today}T00:00:00Z`) + 10 * 86400000).toISOString().slice(0, 10);
  const weekStart = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
  const store = new FactoryStore(null);
  store.importBackupJSON(JSON.stringify(createEmptyFactoryData()));

  // Raw material with small decimal burn (0.4 Ltr in 30d -> unrounded 0.01333/day) + future job ignored
  store.addRawMaterial({ name: 'Hardener', category: 'Glue / Chemical', unit: 'Ltr', stockQty: 1, minQty: 0, avgCost: 200 });
  const raw = store.getState().rawMaterials[0];
  store.addFinishedProduct({ name: 'Flush Door Costed', category: 'Flush Door', grade: 'DOOR', doorType: 'Flush', thickness: '32mm', sizeId: '7x3', sqftPerSheet: 21, sheetStock: 10, minStock: 0, ratePerSqFt: 100, prodCostPerSqFt: 60 });
  store.addFinishedProduct({ name: 'Flush Door Uncosted', category: 'Flush Door', grade: 'DOOR', doorType: 'Flush', thickness: '32mm', sizeId: '7x3', sqftPerSheet: 21, sheetStock: 10, minStock: 0, ratePerSqFt: 100, prodCostPerSqFt: 0 });
  const [doorCosted, doorUncosted] = store.getState().finishedProducts;
  store.addParty({ name: 'Alpha Dealers', phone: '9876540001', city: 'Lucknow', creditLimit: 500000 });
  const party = store.getState().parties[0];

  // Sell 1 sheet of costed (21 sqft * 100 = 2100 rev, cost 1260, margin 840 = 40%) + 1 sheet of uncosted (2100 rev)
  store.createBill({
    partyId: party.id,
    date: today,
    billType: 'NON_GST',
    paymentMode: 'Credit',
    paidAmount: 0,
    items: [
      { productId: doorCosted.id, qty: 1, ratePerSqFt: 100, gstPct: 0 },
      { productId: doorUncosted.id, qty: 1, ratePerSqFt: 100, gstPct: 0 },
    ],
  });

  // One expense linked to a contractor job (must NOT be double-subtracted) + one unlinked expense
  store.addExpense({ title: 'Press Freight', category: 'Freight', amount: 300, mode: 'Cash', date: today });
  const linkedExp = store.getState().expenses[0];
  store.addExpense({ title: 'Office Chai', category: 'Misc', amount: 100, mode: 'Cash', date: today });
  store.addContractor({ name: 'C1', phone: '9876540002', ratePerSheet: 100 });
  const ctr = store.getState().contractors[0];
  const jPast = store.issueContractJob({ contractorId: ctr.id, date: today, process: 'DIRECT', materials: [{ rawId: raw.id, qty: 0.4 }] });
  store.receiveContractJob({
    jobId: jPast.id,
    outputs: [{ productId: doorCosted.id, goodQty: 1, rejectedQty: 0 }],
    rawUsed: { [raw.id]: 0.4 },
    expenseIds: [linkedExp.id],
  });
  const jFuture = store.issueContractJob({ contractorId: ctr.id, date: today, process: 'DIRECT', materials: [{ rawId: raw.id, qty: 0.5 }] });
  store.receiveContractJob({
    jobId: jFuture.id,
    outputs: [{ productId: doorCosted.id, goodQty: 1, rejectedQty: 0 }],
    rawUsed: { [raw.id]: 0.5 },
  });

  // Employee with gross 550 and advance 200 -> netPaid 350; profitBridge must deduct gross 550
  store.addEmployee({ name: 'Helper', phone: '9876540003', role: 'Drying', payType: 'DAILY', basePay: 550, otRatePerHr: 0 });
  const emp = store.getState().employees[0];
  store.setAttendance({ empId: emp.id, date: today, status: 'P', otHours: 0 });
  store.recordAdvance({ empId: emp.id, amount: 200, mode: 'Cash', date: today });
  store.settlePayroll({ empId: emp.id, periodLabel: `${weekStart} – ${today}`, from: weekStart, to: today, daysWorked: 1, otHours: 0, grossEarned: 550, advanceDeducted: 200, mode: 'Cash' });

  const snapshot = structuredClone(store.getState());
  snapshot.contractJobs.find((j) => j.id === jFuture.id).date = futureDate;
  const report = analyzeFactory(snapshot, today);
  assert.equal(report.growth.productMix.door.revenue, 4200);
  assert.equal(report.growth.productMix.door.costCoveredRevenue, 2100);
  assert.equal(report.growth.productMix.door.estimatedMargin, 840);
  assert.equal(report.growth.productMix.door.marginPct, 40);
  assert.equal(report.growth.productMix.door.hasUncostedSkus, true);

  assert.equal(report.growth.profitBridge.expenses, 400);
  assert.equal(report.growth.profitBridge.unlinkedExpenses, 100);
  assert.equal(report.growth.profitBridge.linkedOverheadExcluded, 300);
  assert.equal(report.growth.profitBridge.ownWages, 550);
  assert.equal(report.growth.profitBridge.estNetOperating, 190); // 840 - 100 - 550

  const burn = report.growth.rawBurn.find((r) => r.id === raw.id);
  assert.equal(burn.used30d, 0.4); // excludes future-dated job
  assert.equal(burn.avgDailyUsed, 0.013);
  assert.equal(burn.daysLeft, 7); // floor(0.1 / (0.4/30)) = 7, NOT floor(0.1 / 0.01) = 10
});
