import { normalizePressUsage } from './pressUsage.js';
import { calcBillTotals, calcItemTotals, round2 } from './plywoodMath.js';
import { dueFor } from './finance.js';
import { stockRegister } from './registers.js';
import { createEmptyFactoryData } from '../data/emptyFactoryData.js';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const present = (obj, key) => Object.hasOwn(obj, key);
const fail = path => { throw Error('Invalid backup integrity: ' + path + '. Restore cancelled; reconcile the backup first.'); };
const near = (a, b, tolerance = 0.011) => Math.abs(a - b) <= tolerance;
const comparable = (row, keys) => keys.every(key => present(row, key));
const sum = (rows, key) => round2(rows.reduce((acc, row) => acc + row[key], 0));

function amount(row, key, path, { signed = false, integer = false, optionalNull = false, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (!present(row, key) || optionalNull && row[key] == null) return;
  const n = row[key];
  if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > max || (!signed && n < 0) ||
      (integer && !Number.isSafeInteger(n))) fail(path + '.' + key);
}
function equal(row, key, expected, path, tolerance) {
  if (present(row, key) && !near(row[key], expected, tolerance)) fail(path + '.' + key + ' does not match recorded amounts');
}
function validateTree(value, path) {
  if (Array.isArray(value)) value.forEach((child, i) => validateTree(child, path + '[' + i + ']'));
  else if (record(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) fail(path + '.' + key);
      validateTree(child, path + '.' + key);
    }
  } else if (typeof value === 'number' && !Number.isFinite(value)) fail(path);
}
function rowsOf(row, key, path) {
  if (!present(row, key)) return [];
  if (!Array.isArray(row[key]) || !row[key].every(record)) fail(path + '.' + key);
  return row[key];
}
function identity(rows, path, keys = ['id']) {
  for (const key of keys) {
    const seen = new Set();
    for (const row of rows) {
      if (!present(row, key)) continue; // older auxiliary records need not have a generated ID
      if (typeof row[key] !== 'string' || !row[key].trim()) fail(path + '.' + key);
      const value = key === 'id' ? row[key] : row[key].trim().toUpperCase();
      if (seen.has(value)) fail(path + ' duplicate ' + key + ' ' + value);
      seen.add(value);
    }
  }
}
const nonnegative = ['stockQty','sheetStock','minQty','minStock','avgCost','prodCostPerSqFt','creditLimit','qty','rate','amount','totalAmt','paidAmt','creditAmt','freight','gstRate','discountPct','ratePerSqFt','sqftPerSheet','totalSqFt','gross','discountAmt','taxable','effectiveSheetRate','loadingCharges','freightCharges','extraCharges','subTaxable','taxBase','cgst','sgst','igst','totalTaxAmt','grandTotal','paidAmount','totalSheets','returnedCharges','refundDue','refundPaid','appliedToBalance','stockRestoreValue','unitCostAtSale','unitCost','base','tax','total','goodQty','rejectedQty','receivedQty','returnedQty','wasteQty','usedQty','remainingQty','aGradeSheets','bGradeSheets','scrapSheets','charge','rawCost','totalBatchCost','costPerSheet','taxableAmount','gstAmount','refunded','before','after'];
function numericalRecords(row, path, collection, credit = false) {
  for (const key of nonnegative) amount(row,key,path, { optionalNull: key === 'unitCostAtSale' });
  for (const key of ['gstRate','discountPct']) amount(row,key,path,{max:100});
  for (const key of ['sheetStock','totalSheets','aGradeSheets','bGradeSheets','scrapSheets']) amount(row,key,path,{integer:true});
  amount(row,'roundOff',path,{signed:true,max:1});
  if (collection === 'parties') amount(row,'balance',path);
  if (collection === 'contractors') amount(row,'balance',path,{signed:true});
  // A supplier return can create a recoverable credit (negative payable balance).
  if (collection === 'suppliers') amount(row,'payableBalance',path,{signed:true});
  if (!credit && comparable(row,['grandTotal','paidAmount']) && row.paidAmount > row.grandTotal + .011) fail(path + ' paid amount exceeds total');
  for (const key of ['items','shipments','materials','outputs','rawReturns','rawWaste','pressRuns','allocations','receipts']) {
    const children = rowsOf(row,key,path);
    identity(children,path+'.'+key);
    children.forEach((child,i)=>numericalRecords(child,path+'.'+key+'['+i+']',collection,credit));
  }
  if (present(row,'drying')) {
    if (row.drying != null && !record(row.drying)) fail(path+'.drying');
    if (record(row.drying)) numericalRecords(row.drying,path+'.drying',collection,credit);
  }
}
function salesDocument(doc, path) {
  const items = rowsOf(doc,'items',path);
  if (items.length && ['GST','NON_GST'].includes(doc.billType) && !comparable(doc,['grandTotal','subTaxable','totalTaxAmt','paidAmount'])) fail(path+' missing invoice financial totals');
  for (const [i,line] of items.entries()) {
    amount(line,'qty',path+'.items['+i+']',{integer:true});
    if (present(line,'qty') && line.qty === 0) fail(path+'.items['+i+'].qty');
    if (comparable(line,['qty','sqftPerSheet','ratePerSqFt','discountPct'])) {
      const expected = calcItemTotals({sheets:line.qty,...line});
      for (const key of ['totalSqFt','gross','discountAmt','taxable','effectiveSheetRate']) equal(line,key,expected[key],path+'.items['+i+']');
    }
  }
  if (items.length && items.every(line=>present(line,'taxable'))) equal(doc,'subTaxable',sum(items,'taxable'),path);
  if (comparable(doc,['cgst','sgst','igst'])) equal(doc,'totalTaxAmt',round2(doc.cgst+doc.sgst+doc.igst),path);
  if (comparable(doc,['subTaxable','totalTaxAmt','grandTotal'])) {
    const base = round2(doc.subTaxable + (doc.loadingCharges || 0) + (doc.freightCharges || 0));
    // Original exports contain stored rounding and tax splits. Preserve those exact historical
    // amounts (including the older seed's -0.54 rounding), rather than recalculating old invoices.
    if (present(doc,'roundOff')) equal(doc,'grandTotal',round2(base+doc.totalTaxAmt+doc.roundOff),path);
    else if (Math.abs(doc.grandTotal - (base+doc.totalTaxAmt)) > 1.011) fail(path + '.grandTotal does not match recorded amounts');
  }
  // Current documents record the explicit tax base and extra charges, allowing strict formula checks.
  if (items.length && comparable(doc,['taxBase','extraCharges','gstRate']) &&
      items.every(line => comparable(line,['qty','taxable','totalSqFt']))) {
    const expected = calcBillTotals({...doc,billType:doc.billType==='NON_GST'?'NON_GST':'GST'});
    for (const [key,value] of Object.entries(expected)) equal(doc,key,value,path);
  }
}
function notesAgainstBills(state) {
  const bills = new Map((state.bills || []).map(b=>[b.billNumber,b]));
  const credited = new Map();
  for (const note of state.creditNotes || []) {
    const path = 'creditNotes.'+(note.id||note.billNumber||'?');
    if (note.status === 'VOID') continue;
    const items = rowsOf(note,'items',path);
    for (const [i,line] of items.entries()) {
      amount(line,'qty',path+'.items['+i+']',{integer:true});
      if (present(line,'qty') && line.qty===0) fail(path+'.items['+i+'].qty');
    }
    // A partial credit is a difference of two rounded cumulative totals, so
    // at most one rupee rounding difference is legitimate.
    if (comparable(note,['grandTotal','subTaxable','totalTaxAmt']) && !near(note.grandTotal,note.subTaxable+note.totalTaxAmt,1.011)) fail(path+' credit total does not match recorded amounts');
    if (items.length && items.every(line=>present(line,'taxable')))
      equal(note,'subTaxable',round2(sum(items,'taxable')+(note.returnedCharges||0)),path);
    if (comparable(note,['cgst','sgst','igst'])) equal(note,'totalTaxAmt',round2(note.cgst+note.sgst+note.igst),path);
    if (comparable(note,['appliedToBalance','refundDue'])) equal(note,'grandTotal',round2(note.appliedToBalance+note.refundDue),path);
    if (comparable(note,['refundDue','refundPaid']) && note.refundPaid > note.refundDue+.011) fail(path+' refund exceeds liability');
    if (comparable(note,['paidAmount','grandTotal'])) equal(note,'paidAmount',note.grandTotal,path);
    const bill = bills.get(note.origBillNumber);
    if (!bill) continue; // archived legacy records may not retain the original document
    if (bill.status === 'VOID') fail(path+' references a void invoice');
    if (note.partyId && bill.partyId && note.partyId !== bill.partyId) fail(path+' references a different customer');
    const group = credited.get(bill.billNumber) || {total:0,charges:0,qty:new Map(),base:0,tax:0,applied:0};
    group.total = round2(group.total + (note.grandTotal||0));
    group.charges = round2(group.charges + (note.returnedCharges||0));
    group.base = round2(group.base + (note.subTaxable||0));
    group.tax = round2(group.tax + (note.totalTaxAmt||0));
    group.applied = round2(group.applied + (note.appliedToBalance||0));
    for (const line of items) group.qty.set(line.productId, (group.qty.get(line.productId)||0)+(line.qty||0));
    if (present(bill,'grandTotal') && group.total > bill.grandTotal+.011) fail(path+' total credits exceed invoice');
    if (group.charges > (bill.loadingCharges||0)+(bill.freightCharges||0)+.011) fail(path+' returned charges exceed invoice');
    if (present(bill,'subTaxable') && group.base > bill.subTaxable+(bill.loadingCharges||0)+(bill.freightCharges||0)+.011) fail(path+' taxable credits exceed invoice');
    if (present(bill,'totalTaxAmt') && group.tax > bill.totalTaxAmt+.011) fail(path+' tax credits exceed invoice');
    if (comparable(bill,['grandTotal','paidAmount']) && group.applied > bill.grandTotal-bill.paidAmount+.011) fail(path+' credits applied exceed unpaid invoice');
    for (const [id,qty] of group.qty) {
      const sold = (bill.items||[]).filter(line=>line.productId===id).reduce((n,line)=>n+(line.qty||0),0);
      if ((bill.items||[]).length && qty > sold+.011) fail(path+' returned quantity exceeds invoice');
    }
    credited.set(bill.billNumber,group);
  }
}

/** Validate a decoded restore snapshot before any writes, without modifying historical records. */
export function validateBackupIntegrity(state) {
  if (!record(state) || !record(state.settings)) fail('factory settings');
  validateTree(state,'backup');
  if (present(state,'_pfPages') || present(state,'__storage')) fail('reserved storage metadata');
  const baseline = createEmptyFactoryData();
  const collections = [...Object.keys(baseline).filter(key=>Array.isArray(baseline[key])),
    'assignments','cashEntries','workRates','cashPlan','challans','purchaseReturns'];
  const refs = {bills:['billNumber'],quotations:['billNumber'],creditNotes:['billNumber'],purchaseBills:['grnNumber'],purchaseOrders:['orderNumber'],salesOrders:['orderNumber'],inquiries:['number'],contractJobs:['number'],productionBatches:['batchNo'],purchaseReturns:['number'],challans:['number']};
  for (const key of collections) {
    const rows = rowsOf(state,key,'backup');
    identity(rows,key,['id',...(refs[key]||[])]);
    for (const [i,row] of rows.entries()) {
      const path = key+'.'+(row.id||i);
      numericalRecords(row,path,key,key==='creditNotes');
      if (key === 'contractJobs' && present(row, 'pressUsageRounds')) {
        try {
          const normalized = normalizePressUsage(row.pressUsageRounds, row.date, row.receivedOn);
          if (normalized.length !== row.pressUsageRounds.length || normalized.some((usage,i) => {
            const stored = row.pressUsageRounds[i];
            return usage.start !== stored.start || usage.end !== stored.end || usage.machine !== stored.machine || usage.durationMinutes !== stored.durationMinutes;
          })) fail(path+'.pressUsageRounds');
        } catch { fail(path+'.pressUsageRounds'); }
      }
      if (['bills','quotations','salesOrders'].includes(key)) salesDocument(row,path);
      if (key === 'purchaseBills') {
        if (comparable(row,['totalAmt','paidAmt','creditAmt'])) equal(row,'totalAmt',round2(row.paidAmt+row.creditAmt),path);
        if (comparable(row,['taxableAmount','qty','rate','freight'])) equal(row,'taxableAmount',round2(row.qty*row.rate+row.freight),path);
        if (comparable(row,['taxableAmount','gstRate','gstAmount'])) equal(row,'gstAmount',round2(row.taxableAmount*row.gstRate/100),path);
        if (comparable(row,['taxableAmount','gstAmount'])) equal(row,'totalAmt',round2(row.taxableAmount+row.gstAmount),path);
      }
      if (key === 'purchaseReturns' && comparable(row,['total','base','tax'])) {
        equal(row,'total',round2(row.base+row.tax),path);
        if (row.refunded > row.total+.011) fail(path+' refund exceeds debit note');
      }
      if (key === 'stockAdjustments' && comparable(row,['before','delta','after'])) {
        amount(row,'delta',path,{signed:true,integer:true});
        equal(row,'after',row.before+row.delta,path);
      }
    }
  }
  for (const key of ['attendance','bomRecipes']) if (present(state,key) && (!record(state[key]) || !Object.values(state[key]).every(record))) fail(key);
  notesAgainstBills(state);
  // Reconcile dated opening records against the complete transaction register.
  // Historical snapshots without opening records retain their legacy balances.
  const datedProducts = (state.finishedProducts || []).filter(p => present(p,'openingStock') && typeof p.createdOn === 'string' && typeof p.sizeId === 'string');
  for (const p of datedProducts) amount(p,'openingStock','finishedProducts.'+p.id,{integer:true});
  if (datedProducts.length) {
    const register = stockRegister({...state,finishedProducts:datedProducts},'0001-01-01','9999-12-31');
    for (const r of register) {
      const p = datedProducts.find(p=>p.id===r.id);
      equal(p,'sheetStock',r.closing,'finishedProducts.'+p.id);
    }
  }
  for (const party of state.parties || []) {
    if (!present(party,'openingBalance')) continue;
    const path = 'parties.'+party.id;
    amount(party,'openingBalance',path);
    const bills = (state.bills || []).filter(b=>b.partyId===party.id);
    const receipts = (state.partyPayments || []).filter(r=>r.partyId===party.id);
    if (!bills.every(b=>comparable(b,['grandTotal','paidAmount'])) || !receipts.every(r=>present(r,'openingApplied') || r.billId)) continue;
    for (const r of receipts) amount(r,'openingApplied','partyPayments.'+r.id);
    const expected = round2(party.openingBalance - receipts.reduce((n,r)=>n+(r.openingApplied||0),0) + bills.reduce((n,b)=>n+dueFor(state,b),0));
    equal(party,'balance',expected,path);
  }
  return state;
}
