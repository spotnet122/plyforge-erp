import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDealerComparison,
  analyzeEfficiencyAndTraps,
  analyzeManpowerAndDemand,
  analyzeSupplierComparison,
  buildCEOPlaybook,
  formatDailyCEOBrief,
  getCEORules,
} from '../src/utils/ceoIntelligence.js';
import { analyzeFactory } from '../src/utils/factoryInsights.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';

test('supplier comparison splits same vs other suppliers strictly by material, grade, thickness and unit', () => {
  const bills = [
    { id: 'p1', grnNumber: 'GRN-1', date: '2026-12-01', rawId: 'r1', supplierId: 's1', supplierName: 'Vendor A', unit: 'Sheet', qty: 100, rejectedQty: 5, rate: 150, freight: 500, purchaseDetails: { grade: 'BWP', thickness: '18mm' } },
    { id: 'p2', grnNumber: 'GRN-2', date: '2026-12-05', rawId: 'r1', supplierId: 's2', supplierName: 'Vendor B', unit: 'Sheet', qty: 100, rejectedQty: 1, rate: 140, freight: 200, purchaseDetails: { grade: 'BWP', thickness: '18mm' } },
    // Different grade must NOT be mixed into comparison
    { id: 'p3', grnNumber: 'GRN-3', date: '2026-12-06', rawId: 'r1', supplierId: 's3', supplierName: 'Vendor C', unit: 'Sheet', qty: 100, rejectedQty: 0, rate: 90, freight: 0, purchaseDetails: { grade: 'MR', thickness: '18mm' } },
  ];
  const res = analyzeSupplierComparison(
    bills,
    { rawId: 'r1', unit: 'Sheet', grade: 'BWP', thickness: '18mm' },
    { supplierId: 's1', qty: 100, rate: 160, freight: 0, rejectedQty: 0 }
  );
  assert.equal(res.sameSupplier.count, 1);
  assert.equal(res.others.length, 1);
  assert.equal(res.bestOther.supplierName, 'Vendor B');
  assert.equal(res.bestOther.lastLanded, 142);
  assert.equal(res.bestOther.savingOnQty, 1800); // (160 - 142) * 100
});

test('dealer comparison flags thin/loss margin, market range, and overdue credit limit', () => {
  const product = { id: 'fp1', name: 'Marine 710', sizeId: '8x4', sqftPerSheet: 32, prodCostPerSqFt: 80 };
  const parties = [{ id: 'd1', name: 'Alpha Traders', balance: 60000, creditLimit: 50000, creditDays: 15 }];
  const bills = [
    { id: 'b1', billNumber: 'GST-1', billType: 'GST', status: 'UNPAID', date: '2026-11-20', partyId: 'd1', partyName: 'Alpha Traders', grandTotal: 40000, paidAmount: 0, items: [{ productId: 'fp1', qty: 10, ratePerSqFt: 95, discountPct: 0 }] },
    { id: 'b2', billNumber: 'GST-2', billType: 'GST', status: 'PAID', date: '2026-12-10', partyId: 'd2', partyName: 'Beta Ply', grandTotal: 50000, paidAmount: 50000, items: [{ productId: 'fp1', qty: 10, ratePerSqFt: 102, discountPct: 0 }] },
  ];
  const res = analyzeDealerComparison({
    bills,
    creditNotes: [],
    parties,
    product,
    partyId: 'd1',
    draftRate: 85,
    draftDisc: 0,
    draftQty: 20,
    settings: { ceoTargetMarginPct: 12 },
    asOf: '2026-12-22',
  });
  assert.equal(res.marginGuard.status, 'THIN');
  assert.ok(res.marginGuard.suggestedRate > 90);
  assert.equal(res.sameDealer.isOverLimit, true);
  assert.equal(res.sameDealer.isOverdue, true);
  assert.equal(res.others.bestDealer, 'Beta Ply');
  assert.equal(res.others.maxEffective, 102);
});

test('manpower engine detects low-output wage loss and 7-day demand vs staff gap', () => {
  const data = createEmptyFactoryData();
  data.employees = [
    { id: 'e1', name: 'W1', payType: 'DAILY', basePay: 600, otRatePerHr: 75 },
    { id: 'e2', name: 'W2', payType: 'DAILY', basePay: 600, otRatePerHr: 75 },
  ];
  data.attendance = {
    'e1__2026-12-18': { status: 'P', otHours: 0 },
    'e2__2026-12-18': { status: 'P', otHours: 0 },
    'e1__2026-12-19': { status: 'P', otHours: 0 },
    'e2__2026-12-19': { status: 'P', otHours: 0 },
    'e1__2026-12-22': { status: 'P', otHours: 0 },
    'e2__2026-12-22': { status: 'P', otHours: 0 },
  };
  data.finishedProducts = [{ id: 'fp1', name: 'MR Ply', thickness: '18mm', sizeId: '8x4', sheetStock: 10, minStock: 100, sqftPerSheet: 32, prodCostPerSqFt: 50 }];
  data.productionBatches = [
    { id: 'pb1', date: '2026-12-18', productId: 'fp1', aGradeSheets: 40, bGradeSheets: 0, scrapSheets: 0, totalBatchCost: 60000 },
    { id: 'pb2', date: '2026-12-19', productId: 'fp1', aGradeSheets: 40, bGradeSheets: 0, scrapSheets: 0, totalBatchCost: 60000 },
    { id: 'pb3', date: '2026-12-22', productId: 'fp1', aGradeSheets: 10, bGradeSheets: 0, scrapSheets: 2, totalBatchCost: 18000 },
  ];
  data.salesOrders = [{ id: 'so1', status: 'OPEN', items: [{ productId: 'fp1', qty: 200, billedQty: 0 }] }];

  const mp = analyzeManpowerAndDemand(data, '2026-12-22');
  assert.equal(mp.benchmarkSheetsPerWorkerDay, 20);
  assert.ok(mp.lowOutputFlag);
  assert.equal(mp.lowOutputFlag.date, '2026-12-22');
  assert.ok(mp.lowOutputFlag.estimatedWageLoss > 0);
  assert.equal(mp.demandGap.status, 'SHORT_STAFF');
  assert.ok(mp.demandGap.gap7d > 0);
});

test('efficiency traps, CEO playbook ranking, daily brief, and matched-spec purchase alert work cleanly', () => {
  const data = createEmptyFactoryData();
  data.settings = { ...data.settings, factoryName: 'SSM Infratech', ceoDeadStockDays: 60, ceoDieselSpikePct: 10 };
  data.finishedProducts = [{ id: 'fp1', name: 'Flush Door', thickness: '30mm', sizeId: '7x3', sheetStock: 50, minStock: 10, sqftPerSheet: 21, prodCostPerSqFt: 100 }];
  data.bills = [{ id: 'b1', billNumber: 'GST-1', billType: 'GST', status: 'PAID', date: '2026-09-01', partyId: 'p1', partyName: 'Old Buyer', grandTotal: 50000, paidAmount: 50000, items: [{ productId: 'fp1', qty: 10, ratePerSqFt: 110, taxable: 23100, sqftPerSheet: 21 }] }];
  data.ceoFuelLogs = [
    { id: 'f1', date: '2026-12-20', generator: 'DG-1', hours: 5, litres: 20, cost: 2000 },
    { id: 'f2', date: '2026-12-21', generator: 'DG-1', hours: 5, litres: 30, cost: 3000 },
  ];
  data.purchaseBills = [
    { id: 'pb1', grnNumber: 'G-1', date: '2026-12-01', rawId: 'r1', rawName: 'Core', unit: 'Sheet', qty: 100, rate: 100, freight: 0, purchaseDetails: { grade: 'BWP', thickness: '2mm' } },
    { id: 'pb2', grnNumber: 'G-2', date: '2026-12-05', rawId: 'r1', rawName: 'Core', unit: 'Sheet', qty: 100, rate: 250, freight: 0, purchaseDetails: { grade: 'MR', thickness: '4mm' } },
  ];

  // Different grade/thickness must NOT fire a false rate-rise alert in factoryInsights.
  const insights = analyzeFactory(data, '2026-12-22');
  assert.equal(insights.findings.some((f) => f.title.includes('effective purchase rate rose')), false);

  const traps = analyzeEfficiencyAndTraps(data, '2026-12-22');
  assert.equal(traps.deadStock.length, 1);
  assert.equal(traps.deadStockTotalValue, 50 * 21 * 100);
  assert.ok(traps.fuel.dieselSpike);

  const rules = getCEORules(data.settings);
  assert.equal(rules.deadStockDays, 60);

  const playbook = buildCEOPlaybook(data, '2026-12-22');
  assert.ok(playbook.rankedActions.length >= 2);
  const brief = formatDailyCEOBrief(data, '2026-12-22');
  assert.ok(brief.includes('SSM Infratech — Daily CEO Brief'));
});
