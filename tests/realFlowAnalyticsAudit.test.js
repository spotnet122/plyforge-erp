import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { supplierBalances, documentSales, salesBreakdown } from '../src/utils/finance.js';
import { analyzeFactory } from '../src/utils/factoryInsights.js';
import { briefing } from '../src/utils/control.js';
import { formatDailyCEOBrief } from '../src/utils/ceoIntelligence.js';
import { fmtINR } from '../src/utils/plywoodMath.js';

const date = '2026-12-22';
const fixture = () => ({
  ...createEmptyFactoryData(),
  suppliers: [{ id: 's-credit', name: 'Return supplier', payableBalance: -236 }, { id: 's-debt', name: 'Purchase supplier', payableBalance: 236 }],
  bills: [
    { id: 'old', billNumber: 'GST-1', date: '2026-11-30', taxBase: 4200, grandTotal: 4956, status: 'PAID', items: [], partyId:'c' },
    { id: 'new', billNumber: 'NG-1', date, taxBase: 500, grandTotal: 500, status: 'UNPAID', items: [], partyId:'c' },
    { id: 'void', billNumber: 'GST-2', date, taxBase: 1000, grandTotal: 1180, status: 'VOID', items: [], partyId:'c' },
  ],
  creditNotes: [
    { billNumber: 'CN-1', origBillNumber: 'GST-1', date, subTaxable: 2100, grandTotal: 2478, items: [] },
    { billNumber: 'CN-void', origBillNumber: 'GST-2', date, subTaxable: 100, grandTotal: 118, items: [] },
  ],
});

test('supplier payables and receivables never cancel another supplier’s debt', () => {
  const d = fixture();
  assert.deepEqual(supplierBalances(d.suppliers), { payable: 236, receivable: 236, netPayable: 0 });
  const metrics = analyzeFactory(d, date).metrics;
  assert.equal(metrics.supplierDues, 236);
  assert.equal(metrics.supplierRefundsDue, 236);
  assert.equal(Object.fromEntries(briefing(d, date).metrics)['Supplier payables'], fmtINR(236));
  assert.equal(Object.fromEntries(briefing(d, date).metrics)['Due back from suppliers'], fmtINR(236));
  assert.ok(formatDailyCEOBrief(d, date).includes('Due back from suppliers: ' + fmtINR(236)));
  assert.deepEqual(supplierBalances(), { payable: 0, receivable: 0, netPayable: 0 });
});

test('credit notes belong to their own document dates, while linked original-invoice analysis is unchanged', () => {
  const d = fixture();
  const nov = { fromDate: '2026-11-01', toDate: '2026-11-30' };
  const dec = { fromDate: '2026-12-01', toDate: '2026-12-31' };
  const old = documentSales(d.bills, d.creditNotes, nov);
  const current = documentSales(d.bills, d.creditNotes, dec);
  assert.equal(old.netBeforeTax, 4200);
  assert.equal(current.grossBeforeTax, 500);
  assert.equal(current.creditsBeforeTax, 2100);
  assert.equal(current.netBeforeTax, -1600);
  assert.equal(current.gross, 500);
  assert.equal(current.credits, 2478);
  assert.equal(current.net, -1978);
  const all = documentSales(d.bills, d.creditNotes);
  assert.equal(all.netBeforeTax, old.netBeforeTax + current.netBeforeTax);
  assert.equal(all.netBeforeTax, salesBreakdown(d.bills, d.creditNotes).total);
  const report = analyzeFactory(d, date, dec);
  assert.equal(report.metrics.documentSales.netBeforeTax, -1600);
  assert.equal(report.metrics.invoiced.total, 500); // selected invoice cohort
  const day = Object.fromEntries(briefing(d, date).metrics);
  assert.equal(day['Gross bills today'], fmtINR(500));
  assert.equal(day['Credits today'], fmtINR(2478));
  assert.equal(day['Net bills today'], fmtINR(-1978));
});

test('advisor raw stock references display the material and unit rather than opaque internal IDs', () => {
  const d = fixture();
  d.rawMaterials = [{ id: 'e396dea4-0a19-42ff-b4f8-f84280ac7d55', name: 'Glue', unit: 'Kg', stockQty: 0, minQty: 10 }];
  const result = analyzeFactory(d, date);
  assert.equal(result.findings.find(f => f.title.includes('Glue')).ref, 'Glue · Kg');
  assert.ok(!JSON.stringify(result.findings).includes(d.rawMaterials[0].id));
});

test('settled payroll corrections affect cash only on the actual settlement date', async () => {
  const { bookRows } = await import('../src/utils/control.js');
  const { payrollCorrectionPayments } = await import('../src/utils/finance.js');
  const d = fixture();
  d.salaryPayouts = [{
    id: 'pay', empName: 'Worker A', date: '2026-12-21', netPaid: 550, mode: 'Cash',
    corrections: [
      { id:'c1', date: '2026-12-20', settlement: { kind:'PAID', amount:75, date, mode:'Cash' } },
      { id:'c2', date: '2026-12-20', settlement: { kind:'RECOVERED', amount:25, date, mode:'Bank' } },
      { id:'c3', date: '2026-12-19', settlement: { kind:'ADJUSTED', amount:100, date, mode:'Cash' } },
      { id:'c4', date: '2026-12-19', estimatedDifference: 100 },
    ],
  }];
  assert.equal(payrollCorrectionPayments(d.salaryPayouts).length, 2);
  assert.deepEqual(bookRows(d).map(r => r.value), [-75, 25, -550]);
  const result = analyzeFactory(d, date, { fromDate: date, toDate: date });
  assert.equal(result.metrics.cashIn, 25);
  assert.equal(result.metrics.cashOut, 75);
  assert.equal(result.metrics.netCashflow, -50);
});

test('drying inventory loss is disclosed but does not count as another cash expense', () => {
  const d = fixture();
  d.purchaseBills = [
    { id:'l1', date, dryQty:90, drying: { date, lossQty:10, lossCost:1050, costTreatment:'INVENTORY_LOSS' }, paidAmt:10500 },
    { id:'older', date, drying: { date, lossQty:5 }, paidAmt:0 },
  ];
  const { metrics } = analyzeFactory(d, date, { fromDate: date, toDate: date });
  assert.equal(metrics.dryingLossValue, 1050);
  assert.equal(metrics.dryingLossUnknown, 1);
  assert.equal(metrics.cashOut, 10500);
});
