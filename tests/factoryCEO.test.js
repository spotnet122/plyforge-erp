import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityPlan,dailyActual,factoryExceptions} from '../src/utils/factoryCEO.js';
test('unknown inputs never become a fictitious target; genuine zero does',()=>{
 assert.equal(capacityPlan({}).gross,null);
 const scenario={material:[{available:40,perUnit:2}],workers:2,hours:5,unitsPerWorkerHour:3,presses:1,pressHours:1,cycleMinutes:15,unitsPerCycle:10,plannedLossPct:10};
 assert.equal(capacityPlan(scenario).accepted,18);
 assert.deepEqual(capacityPlan(scenario).bottlenecks,['Material']);
 scenario.material[0].available=0;assert.equal(capacityPlan(scenario).gross,0);
});
test('linked contractor output is counted once, not press run + stock posting',()=>{
 const date='2026-12-19';
 const job={id:'j',date,status:'APPROVED',outputs:[{productId:'sku',goodQty:9,rejectedQty:1}],pressRuns:[{id:'press',date,productId:'sku',cycles:2}]};
 const batch={contractJobId:'j',pressRunId:'press',date,productId:'sku',aGradeSheets:9};
 assert.deepEqual(dailyActual({contractJobs:[job],productionBatches:[batch]},date,'sku'),{accepted:9,reject:1,loggedRuns:1,cycles:2,pending:0});
 job.status='RECEIVED';assert.equal(dailyActual({contractJobs:[job],productionBatches:[batch]},date).accepted,0);
});
test('unlinked B grade is attributed to its own SKU and overpaid invoices do not generate drafts',()=>{
 const date='2026-12-19',b={date,productId:'a',bGradeProductId:'b',aGradeSheets:6,bGradeSheets:2};
 assert.equal(dailyActual({productionBatches:[b]},date,'b').accepted,2);
 assert.equal(factoryExceptions({bills:[{billType:'GST',grandTotal:10,paidAmount:20,dueDate:'2026-12-01'}]},date).length,0);
});