import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardBootstrap } from '../worker/dashboardBootstrap.js';
import { summarizeDashboard } from '../src/utils/dashboardSummary.js';
import { summarizeCompactBriefing } from '../src/utils/compactBriefing.js';
import { briefing } from '../src/utils/control.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { filterFactoryStateForUser } from '../worker/rbac.js';
import { productionOutput } from '../src/utils/factoryCEO.js';
import { documentSales, supplierBalances } from '../src/utils/finance.js';

const day='2026-12-30';
const owner={role:'OWNER'}, operator={role:'OPERATOR'};
const visibleOwnerKeys=['billing','totalSales','gstSales','nonGstSales','totalGstCollected','stockValuation','totalReceivable','totalSupplierPayable','totalSupplierRefundDue','totalAdvances','totalExpenses'];

test('dashboard bootstrap is exactly the same calculation as full Home, with original owner KPI arithmetic',()=>{
  const d=structuredClone(SEED_FACTORY_DATA);
  const original=structuredClone(d);
  const compact=buildDashboardBootstrap(d,owner,day);
  assert.deepEqual(compact.dashboard,summarizeDashboard(d,owner.role,day));
  assert.deepEqual(d,original,'read projection must not mutate source state');
  const s=compact.dashboard.stats;
  const valid=d.bills.filter(b=>b.status!=='VOID');
  const gross=(type,key)=>valid.filter(b=>b.billType===type).reduce((sum,b)=>sum+Number(b[key]||0)-d.creditNotes.filter(c=>c.status!=='VOID'&&c.origBillNumber===b.billNumber).reduce((a,c)=>a+Number(c[key]||0),0),0);
  const bill=documentSales(d.bills,d.creditNotes);
  assert.deepEqual(s.billing,{gross:bill.gross,credits:bill.credits,net:bill.net});
  assert.equal(s.totalSales,bill.net);
  assert.equal(s.gstSales,gross('GST','grandTotal'));
  assert.equal(s.nonGstSales,gross('NON_GST','grandTotal'));
  assert.equal(s.totalGstCollected,gross('GST','totalTaxAmt'));
  assert.equal(s.stockValuation,d.finishedProducts.reduce((a,p)=>a+Number(p.sheetStock||0)*Number(p.sqftPerSheet||32)*Number(p.prodCostPerSqFt||0),0));
  assert.equal(s.totalReceivable,d.parties.reduce((a,p)=>a+Number(p.balance||0),0));
  assert.deepEqual([s.totalSupplierPayable,s.totalSupplierRefundDue],[supplierBalances(d.suppliers).payable,supplierBalances(d.suppliers).receivable]);
  const active=d.employees.filter(e=>e.active!==false);
  assert.equal(s.totalAdvances,active.reduce((a,e)=>a+Number(e.advanceBalance||0),0));
  assert.equal(s.totalExpenses,d.expenses.filter(e=>e.status!=='VOID').reduce((a,e)=>a+Number(e.amount||0),0));
  assert.equal(s.todayOutput.accepted,productionOutput(d,day).accepted);
  assert.equal(s.todayOutput.contractor,productionOutput(d,day).contractor);
  assert.equal(s.allOutput.accepted,productionOutput(d).accepted);
  const full=briefing(d,day);
  assert.deepEqual(compact.briefing,summarizeCompactBriefing(d,day));
  assert.equal(compact.briefing.totalAlerts,full.alerts.length);
  assert.deepEqual(compact.briefing.metrics,full.metrics);
  assert.deepEqual(compact.briefing.alerts,full.alerts.slice(0,3));
});

test('void bills, active credits, taxes, attendance, stock, and supplier credit remain exact',()=>{
  const d=createEmptyFactoryData();
  d.settings.factoryName='Synthetic only';
  d.bills=[
    {id:'1',billNumber:'GST-X',billType:'GST',status:'UNPAID',date:day,grandTotal:118,totalTaxAmt:18,items:[{qty:2}]},
    {id:'2',billNumber:'NG-X',billType:'NON_GST',status:'PAID',date:day,grandTotal:50,totalTaxAmt:0,items:[{qty:5}]},
    {id:'3',billNumber:'GST-V',billType:'GST',status:'VOID',date:day,grandTotal:999,totalTaxAmt:999,items:[{qty:99}]},
  ];
  d.creditNotes=[
    {id:'cn',origBillNumber:'GST-X',date:day,grandTotal:59,totalTaxAmt:9},
    {id:'void-cn',origBillNumber:'GST-X',status:'VOID',date:day,grandTotal:999,totalTaxAmt:999},
    {id:'cn-for-void',origBillNumber:'GST-V',date:day,grandTotal:999,totalTaxAmt:999},
  ];
  d.finishedProducts=[{id:'a',name:'Panel',sheetStock:4,minStock:5,sqftPerSheet:10,prodCostPerSqFt:3}];
  d.rawMaterials=[{id:'r',name:'Wood',stockQty:2,minQty:3,unit:'CFT'}];
  d.employees=[{id:'a',advanceBalance:12},{id:'b',advanceBalance:10},{id:'c',active:false,advanceBalance:99}];
  d.attendance={'a__2026-12-30':{status:'HD'},'b__2026-12-30':{status:'A'},'c__2026-12-30':{status:'P'}};
  d.suppliers=[{id:'s1',payableBalance:11},{id:'s2',payableBalance:-12}];
  d.parties=[{balance:20},{balance:30}];
  d.expenses=[{amount:12},{amount:100,status:'VOID'}];
  const s=summarizeDashboard(d,'OWNER',day).stats;
  assert.deepEqual([s.totalSales,s.billing.gross,s.billing.credits,s.gstSales,s.nonGstSales,s.totalGstCollected],[109,168,59,59,50,9]);
  assert.deepEqual([s.gstCount,s.nonGstCount,s.totalSheets,s.totalSqFt,s.stockValuation,s.presentToday,s.activeEmpCount,s.totalAdvances,s.totalReceivable,s.totalExpenses],[1,1,4,40,120,1,2,22,50,12]);
  assert.deepEqual([s.totalSupplierPayable,s.totalSupplierRefundDue,s.lowRawCount,s.lowFinishedCount],[11,12,1,1]);
});

test('operator bootstrap is an allowlisted read model: no private costs, owner totals, notes or invoice line details',()=>{
  const d=structuredClone(SEED_FACTORY_DATA);
  const marker='PRIVATE_MARKER';
  d.settings.accountNo=marker;
  d.settings.ceoTargetMarginPct=123456789;
  d.ceoActions=[{status:'OPEN',dueDate:day,title:marker,owner:marker}];
  d.finishedProducts[0].sheetStock=0;
  d.finishedProducts[0].prodCostPerSqFt=123456789;
  d.finishedProducts[0].privateNotes=marker;
  d.rawMaterials[0].stockQty=0;
  d.rawMaterials[0].avgCost=123456789;
  d.rawMaterials[0].privateNotes=marker;
  d.bills[0].grandTotal=123456789;
  d.bills[0].privateNotes=marker;
  d.bills[0].items[0].unitCostAtSale=123456789;
  d.contractJobs[0].note=marker;
  d.contractJobs[0].overhead=123456789;
  const staged=buildDashboardBootstrap(d,operator,day);
  assert.deepEqual(staged.dashboard,summarizeDashboard(filterFactoryStateForUser(d,operator),operator.role,day));
  assert.deepEqual(Object.keys(staged.settings).sort(),['activeRole','activeTheme','factoryName']);
  assert.equal(staged.settings.activeRole,'OPERATOR');
  assert.equal(staged.briefing,null);
  for(const key of visibleOwnerKeys) assert.equal(Object.hasOwn(staged.dashboard.stats,key),false,key);
  assert.doesNotMatch(JSON.stringify(staged),/PRIVATE_MARKER|123456789|grandTotal|prodCostPerSqFt|unitCostAtSale|avgCost|materials|items|ceoActions|accountNo/);
  assert.equal(staged.dashboard.recentBills[0].sheetQty,(d.bills[0].items||[]).reduce((s,i)=>s+Number(i.qty||0),0));
  assert.equal(staged.dashboard.recentJobs[0].materialCount,d.contractJobs[0].materials.length);
  assert.equal(buildDashboardBootstrap(d,{role:'ADMIN'},day),null);
  assert.equal(buildDashboardBootstrap(d,{},day),null);
});

test('large synthetic warehouse keeps staged transfer small without losing aggregate counts',()=>{
  const d=createEmptyFactoryData();
  d.finishedProducts=Array.from({length:2500},(_,i)=>({id:'p'+i,name:'SKU '+i,thickness:'18mm',sheetStock:1,minStock:10,prodCostPerSqFt:50,sqftPerSheet:32,unneeded:'x'.repeat(500)}));
  d.rawMaterials=Array.from({length:2000},(_,i)=>({id:'m'+i,name:'Raw '+i,stockQty:1,minQty:10,unit:'CFT',avgCost:42,unneeded:'x'.repeat(500)}));
  const result=buildDashboardBootstrap(d,operator,day);
  const full=summarizeDashboard(d,operator.role,day);
  const stagedBytes=Buffer.byteLength(JSON.stringify(result));
  const stateBytes=Buffer.byteLength(JSON.stringify(d));
  assert.equal(result.dashboard.stats.totalSheets,2500);
  assert.equal(result.dashboard.stats.lowFinishedCount,2500);
  assert.equal(result.dashboard.stats.lowRawCount,2000);
  assert.equal(result.dashboard.stats.lowFinished.length,50);
  assert.equal(result.dashboard.stats.lowRaw.length,50);
  assert.equal(full.stats.lowFinished.length,2500);
  assert.equal(full.stats.lowRaw.length,2000);
  assert.ok(stagedBytes<15000 && stagedBytes<stateBytes/100,`${stagedBytes} staged vs ${stateBytes} full`);
});
