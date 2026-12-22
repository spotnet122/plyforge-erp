import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FactoryStore } from '../src/services/factoryStore.js';
import { todayISO, round2 } from '../src/utils/plywoodMath.js';
import { payWindow } from '../src/utils/reconciliation.js';
import { executeCommand } from '../worker/transactions.js';

const day = todayISO();
const offsetDay = (n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const plant = (opening = 0, cost = 10, area = 21) => {
  const s = new FactoryStore(null, { emptyOnInit: true });
  s.addFinishedProduct({ name:'Panel', grade:'DOOR', doorType:'Panel', sheetStock:opening,
    sqftPerSheet:area, sizeId:'7x3', prodCostPerSqFt:cost, ratePerSqFt:100 });
  s.addRawMaterial({ name:'Core', unit:'sheet', stockQty:100, avgCost:500 });
  s.addSupplier({name:'Supplier',phone:'9000000001'});
  const p = s.addParty({name:'Customer',phone:'9000000002'});
  const c = s.addContractor({name:'Contractor',phone:'9000000003',ratePerSheet:20});
  const e = s.addEmployee({name:'Worker',basePay:600,otRatePerHr:75});
  const rawId=s.data.rawMaterials[0].id, productId=s.data.finishedProducts[0].id;
  const doc = (extra={})=>({ partyId:p.id,billType:'GST',items:[{productId,qty:1,ratePerSqFt:100.25}], ...extra });
  return {s,rawId, productId,p,c,e,doc};
};

test('blank and zero rate updates cannot change inventory price; free invoice needs an explicit reason', () => {
  const {s,productId,doc}=plant(3);
  const before=s.exportBackupJSON();
  for(const bad of ['',0,'abc',-3]) assert.throws(()=>s.updateFinishedRate(productId,bad),/selling rate/);
  assert.equal(s.exportBackupJSON(),before);
  const input=doc({items:[{productId,qty:1,ratePerSqFt:0}]});
  assert.throws(()=>s.createBill(input),/reason/);
  const invoice=s.createBill({...input,freeGoodsReason:'Approved display sample'});
  assert.equal(invoice.freeGoodsReason,'Approved display sample');
  assert.equal(invoice.grandTotal,0);
  assert.equal(s.data.finishedProducts[0].sheetStock,2);
});

test('historical sale or dispatch cannot use stock created after their date', () => {
  const {s,productId,doc,rawId}=plant();
  s.logProductionBatch({productId,coreId:rawId,coreUsed:5,aGradeSheets:5});
  const before=s.exportBackupJSON();
  assert.throws(()=>s.createBill(doc({date:offsetDay(-1)})), /stock|date/i);
  assert.throws(()=>s.createChallan({productId,date:offsetDay(-1),qty:1,purpose:'Sample',party:'Receiver',
    vehicle:'UP',destination:'Outside'}), /stock|date/i);
  assert.equal(s.exportBackupJSON(),before);
});

test('returned stock adds original invoice inventory value to today stock and flags legacy cost estimate', () => {
  const {s,productId,rawId,doc}=plant(9,310/21);
  const bill=s.createBill(doc({items:[{productId,qty:9,ratePerSqFt:100}]}));
  s.logProductionBatch({productId,coreId:rawId,coreUsed:1,aGradeSheets:1});
  assert.equal(round2(s.data.finishedProducts[0].prodCostPerSqFt*21),500);
  const note=s.createCreditNoteReturn({origBillId:bill.id,returnQtyByProduct:{[productId]:1}});
  assert.equal(note.items[0].stockRestoreBasis,'ORIGINAL_INVOICE_COST');
  assert.equal(round2(note.items[0].stockRestoreValue),310);
  assert.equal(round2(s.data.finishedProducts[0].sheetStock*s.data.finishedProducts[0].prodCostPerSqFt*21),810);
});

test('partially returned purchase lot can dry remainder; drying loss cost is inventory-only', () => {
  const {s,rawId}=plant();
  const lot=s.inwardRawMaterial({id:rawId,supplierId:s.data.suppliers[0].id,addQty:10,unitCost:500});
  s.returnPurchase({purchaseId:lot.id,quantity:1,reason:'Reject one'});
  const drying=s.recordLotDrying({lotId:lot.id,dryQty:8,workerHours:1});
  assert.equal(drying.wetQty,9);
  assert.equal(drying.lossQty,1);
  assert.equal(drying.lossCost,500);
  assert.equal(drying.costTreatment,'INVENTORY_LOSS');
  assert.equal(s.data.rawMaterials[0].stockQty,108);
  assert.equal(s.data.expenses.length,0);
});

test('part-return tax components cumulatively match original invoice per component', () => {
  const {s,doc,productId}=plant(5);
  const bill=s.createBill(doc({items:[{productId,qty:5,ratePerSqFt:100.25}]}));
  const notes=[];
  for(let i=0;i<5;i++) notes.push(s.createCreditNoteReturn({origBillId:bill.id,returnQtyByProduct:{[productId]:1}}));
  for(const key of ['cgst','sgst','igst','grandTotal','totalTaxAmt'])
    assert.equal(round2(notes.reduce((sum,row)=>sum+row[key],0)),bill[key],key);
});

test('inquiry remains NEW on draft/failing save and gets linked atomically with actual quotation', () => {
  const {s,doc}=plant(1);
  const inq=s.addInquiry({name:'Customer',phone:'9000000002'});
  assert.equal(inq.number,'INQ-S-1');
  assert.throws(()=>s.updateInquiryStatus(inq.id,'QUOTED'),/linked quotation/);
  assert.equal(s.data.inquiries[0].status,'NEW');
  const q=s.createQuotation(doc({billType:'QUOTE',sourceInquiryId:inq.id}));
  assert.equal(s.data.inquiries[0].quotationId,q.id);
  assert.equal(s.data.inquiries[0].status,'QUOTED');
  assert.throws(()=>s.createQuotation(doc({sourceInquiryId:inq.id})),/already/);
});

test('employee task cannot predate job, and assigned hours and overtime fit one day in either entry order', () => {
  const {s,c,e,rawId}=plant();
  const job=s.issueContractJob({contractorId:c.id,materials:[{rawId,qty:5}]});
  assert.throws(()=>s.assignWorker({empId:e.id,date:offsetDay(-1),jobId:job.id,task:'Press',hours:1}),/date/);
  s.setAttendance({empId:e.id,date:day,status:'P',otHours:4});
  assert.throws(()=>s.assignWorker({empId:e.id,date:day,jobId:job.id,task:'Press',hours:21}),/24 hours/);
  s.assignWorker({empId:e.id,date:day,jobId:job.id,task:'Press',hours:20});
  assert.throws(()=>s.setAttendance({empId:e.id,date:day,status:'P',otHours:5}),/24 hours/);
});

test('review on unconfigured/mismatched contractor standards requires actual owner confirmation on command path', () => {
  const {s,c,rawId,productId}=plant();
  const job=s.issueContractJob({contractorId:c.id,materials:[{rawId,qty:0.01}]});
  s.receiveContractJob({jobId:job.id,outputs:[{productId,goodQty:500}],rawUsed:{[rawId]:0.01}});
  assert.match(s.contractJobReview(job.id)[0],/No material consumption standard/);
  const cmd={name:'approveContractJob',args:[job.id],id:crypto.randomUUID()};
  const owner={id:'owner',name:'Owner',role:'OWNER'}, operator={id:'operator',name:'Operator',role:'OPERATOR'};
  assert.throws(()=>executeCommand(s.data,cmd,owner),/confirmation|review/i);
  const reviewCmd={...cmd,args:[job.id,{reviewReason:'Owner inspected process, approved measured usage.'}]};
  assert.throws(()=>executeCommand(s.data,reviewCmd,operator),/owner/i);
  const approved=executeCommand(s.data,reviewCmd,owner);
  assert.equal(approved.contractJobs[0].productionReview.status,'CONFIRMED');
  assert.equal(approved.finishedProducts[0].sheetStock,500);
});

test('press and direct batch overlap requires distinct reference and review reason; duplicate reference blocks', () => {
  const {s,c,rawId,productId}=plant();
  const job=s.issueContractJob({contractorId:c.id,materials:[{rawId,qty:10}],process:'PRESS'});
  const press={jobId:job.id,machine:'Press #1',start:day+'T09:00',end:day+'T10:00',cycles:1,productId,goodQty:1,
    productionReference:'Work-1'};
  s.recordContractPressRun(press);
  const batch={date:day,machine:'Press #1',productId,coreId:rawId,coreUsed:1,aGradeSheets:1};
  assert.equal(s.productionBatchReview(batch).length,1);
  assert.throws(()=>s.logProductionBatch(batch),/overlap/);
  assert.throws(()=>s.logProductionBatch({...batch,productionReference:'Work-1',duplicateReviewReason:'different work'}),/already/);
  const actual=s.logProductionBatch({...batch,productionReference:'Work-2',duplicateReviewReason:'Afternoon run, separate input.'});
  assert.equal(actual.duplicateReview.reason,'Afternoon run, separate input.');
});

test('early purchase order receipt requires explicit date exception and persists reason', () => {
  const {s,rawId}=plant();
  const order=s.createPurchaseOrder({supplierId:s.data.suppliers[0].id,date:offsetDay(1),items:[{rawId,qty:10,rate:20}]});
  const input={id:rawId,addQty:2,unitCost:20,date:day,purchaseOrderId:order.id,expectedReceived:0};
  assert.throws(()=>s.inwardRawMaterial(input),/before the purchase/);
  assert.equal(s.data.purchaseBills.length,0);
  assert.equal(s.inwardRawMaterial({...input,earlyReceiptReason:'Supplier delivered one day early'}).earlyReceiptReason,'Supplier delivered one day early');
});

test('payroll correction remains pending and explicit recorded settlement is immutable and directional', () => {
  const {s,e}=plant();
  s.setAttendance({empId:e.id,date:day,status:'P',otHours:0});
  const payout=s.settlePayroll({empId:e.id,...payWindow(e,day),periodLabel:'Week',daysWorked:1,
    otHours:0,grossEarned:600,advanceDeducted:0});
  s.correctPaidShift({payoutId:payout.id,date:day,status:'P',otHours:1,reason:'Supervisor approved extra hour'});
  const correction=s.data.salaryPayouts[0].corrections[0];
  assert.equal(correction.estimatedDifference,75);
  assert.equal(correction.settlementStatus,'PENDING');
  const input={payoutId:payout.id,correctionId:correction.id,mode:'Cash',reference:'Wage correction receipt 1'};
  assert.throws(()=>s.settlePayrollCorrection({...input,kind:'RECOVERED'}),/direction/);
  const settled=s.settlePayrollCorrection({...input,kind:'PAID'});
  assert.equal(settled.settlement.amount,75);
  assert.equal(settled.settlementStatus,'PAID');
  assert.equal(s.data.salaryPayouts[0].netPaid,600);
  assert.throws(()=>s.settlePayrollCorrection({...input,kind:'PAID'}),/unsettled/);
});
