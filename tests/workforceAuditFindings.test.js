import test from 'node:test';
import assert from 'node:assert/strict';
import { contractorAccountSummary, undriedReceiptQty, correctionState } from '../src/utils/workforceAudit.js';
import { analyzeManpowerAndDemand } from '../src/utils/ceoIntelligence.js';

test('approved contractor work remains gross after partial and complete settlement', () => {
  const contractor = { id: 'a', balance: 600 };
  const data = {
    contractJobs: [
      { contractorId: 'a', status: 'APPROVED', charge: 1200, paidAmount: 600 },
      { contractorId: 'a', status: 'SETTLED', charge: 480, paidAmount: 480 },
      { contractorId: 'a', status: 'RECEIVED', charge: 2000 },
      { contractorId: 'b', status: 'APPROVED', charge: 1500 },
    ],
    contractorAdvances: [
      { contractorId: 'a', type: 'ADVANCE', amount: 500 },
      { contractorId: 'a', type: 'DEDUCTION', jobId: 'a-job', amount: 100 },
      { contractorId: 'b', type: 'ADVANCE', amount: 100 },
    ],
  };
  const summary = contractorAccountSummary(data, contractor);
  assert.equal(summary.approved, 1680);
  assert.equal(summary.paid, 1080);
  assert.equal(summary.advances, 500);
  assert.equal(summary.deductions, 100);
  assert.equal(summary.unallocated, 500);
  assert.equal(summary.net, 0);
});

test('approved units retain actual approval date without requiring attendance on that date', () => {
  const data = {
    employees: [{ id:'e', payType:'DAILY', basePay:600, otRatePerHr:75 }],
    attendance: { 'e__2026-12-20': { status:'P', otHours:0 } },
    assignments: [{jobId:'j',date:'2026-12-20',hours:4}],
    contractJobs: [{ id:'j', date:'2026-12-19', receivedOn:'2026-12-21', approvedOn:'2026-12-22', status:'APPROVED', outputs:[{ productId:'p', goodQty:20, rejectedQty:0 }] }],
    finishedProducts: [{id:'p', name:'Door'}],
  };
  const mp = analyzeManpowerAndDemand(data,'2026-12-22');
  assert.equal(mp.totalProdSheets30d,20);
  assert.equal(mp.matchedProdSheets30d,0);
  assert.equal(mp.avgWagePerSheet,null);
  assert.equal(mp.avgSheetsPerWorkerDay,null);
  assert.equal(mp.lowOutputFlag,null);
  assert.equal(mp.productivityCoverage.incomplete,true);
  assert.equal(mp.productivityCoverage.unmatchedOutputQty,20);
  assert.equal(mp.productivityCoverage.recordedJobHours,4);
  assert.equal(mp.productivityCoverage.jobsWithRecordedHours,1);
});

test('only matched productivity samples enter the daily output denominator', () => {
  const data = {
    employees: [{ id:'e', payType:'DAILY', basePay:600, otRatePerHr:75 }],
    attendance: { 'e__2026-12-20': { status:'P', otHours:0 }, 'e__2026-12-21': { status:'P', otHours:0 } },
    productionBatches: [
      { date:'2026-12-20',productId:'p',aGradeSheets:10 },
      { date:'2026-12-22',productId:'p',aGradeSheets:20 },
      { date:'2026-11-01',productId:'p',aGradeSheets:60 },
    ], finishedProducts:[{id:'p',name:'Door'}],
  };
  const mp = analyzeManpowerAndDemand(data,'2026-12-22');
  assert.equal(mp.totalProdSheets30d,30);
  assert.equal(mp.matchedProdSheets30d,10);
  assert.equal(mp.avgSheetsPerWorkerDay,10);
  assert.equal(mp.avgWagePerSheet,60);
  assert.equal(mp.lowOutputFlag,null);
  assert.equal(mp.productivityCoverage.unmatchedAttendanceDays,1);
});

test('partial return leaves remaining undried lot quantity', () => {
  assert.equal(undriedReceiptQty({ purchaseReturns:[{purchaseId:'lot',qty:1},{purchaseId:'other',qty:100}] }, {id:'lot',qty:10}),9);
});

test('paid shift correction distinguishes pending payment from recovery without changing original paid amount', () => {
  assert.equal(correctionState({estimatedDifference:75}).label,'Pending payment to worker');
  assert.equal(correctionState({estimatedDifference:-75}).label,'Pending recovery / adjustment');
  assert.equal(correctionState({estimatedDifference:75,settlementStatus:'PAID'}).pending,false);
  assert.equal(correctionState({estimatedDifference:0}).pending,false);
});

test('adjusted payroll correction is explicitly noncash', () => {
  assert.equal(correctionState({estimatedDifference:75, settlement:{kind:'ADJUSTED'}}).label,'Adjusted (noncash)');
});
