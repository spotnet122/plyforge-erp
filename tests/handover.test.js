import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FactoryStore} from '../src/services/factoryStore.js';
import {SEED_FACTORY_DATA} from '../src/data/seedFactoryData.js';
import {contractorSettlement,sendPublicInquiry,commercialPrintDocument,validateNewContractorPayments} from '../src/utils/handover.js';
import {compareAndSaveFactorySnapshot} from '../worker/factorySnapshot.js';

function fixture(){
  const store=new FactoryStore();
  store.importBackupJSON(JSON.stringify(SEED_FACTORY_DATA));
  const contractor=store.addContractor({name:'Handover test',phone:'9000000000',ratePerSheet:12});
  const state=store.getState();
  const job=store.issueContractJob({contractorId:contractor.id,materials:[{rawId:state.rawMaterials[0].id,qty:10}]});
  store.receiveContractJob({jobId:job.id,outputs:[{productId:state.finishedProducts[0].id,goodQty:100}]});
  store.approveContractJob(job.id);
  return {store,contractor,job,read:()=>store.getState().contractJobs.find(x=>x.id===job.id)};
}
test('₹1,200 job with ₹500 advance and ₹100 deduction rejects gross and settles at net',()=>{
  const {store,contractor,job,read}=fixture();
  for(const [type,amount] of [['ADVANCE',500],['DEDUCTION',100]]) store.recordContractorAdjustment({contractorId:contractor.id,jobId:job.id,type,amount});
  assert.equal(contractorSettlement(store.getState(),read()).payable,600);
  const before=store.exportBackupJSON();
  assert.throws(()=>store.payContractor({jobId:job.id,amount:1200}),/net payable/);
  assert.equal(store.exportBackupJSON(),before);
  store.payContractor({jobId:job.id,amount:600});
  assert.equal(read().status,'SETTLED');
  assert.equal(contractorSettlement(store.getState(),read()).net,0);
  assert.throws(()=>store.payContractor({jobId:job.id,amount:1}),/approved job/);
});
test('unallocated advance caps overall payout and can be allocated only once',()=>{
  const {store,contractor,job,read}=fixture();
  const adjustment=store.recordContractorAdjustment({contractorId:contractor.id,amount:500});
  assert.equal(contractorSettlement(store.getState(),read()).payable,700);
  assert.throws(()=>store.payContractor({jobId:job.id,amount:1200}),/net payable/);
  store.allocateContractorAdjustment({adjustmentId:adjustment.id,jobId:job.id});
  assert.throws(()=>store.allocateContractorAdjustment({adjustmentId:adjustment.id,jobId:job.id}),/unallocated/);
  store.payContractor({jobId:job.id,amount:700});
  assert.equal(read().status,'SETTLED');
});
test('inquiry succeeds only on an actual server reference, with data preserved on error',async()=>{
  const draft={name:'Dummy only',phone:'9000000000'};
  const before=JSON.stringify(draft);
  for(const status of [404,500,undefined]){
    await assert.rejects(sendPublicInquiry({submitPublicInquiry:async()=>{throw Object.assign(new Error('failure'),{status});}},draft),/Could not send/);
  }
  await assert.rejects(sendPublicInquiry({submitPublicInquiry:async()=>({})},draft),/did not confirm/);
  assert.equal(JSON.stringify(draft),before);
  assert.equal((await sendPublicInquiry({submitPublicInquiry:async()=>({inquiry:{number:'INQ-101'}})},draft)).number,'INQ-101');
});
test('two writes sharing a version cannot overwrite each other',async()=>{
  let current=3,stored='';
  const db={prepare(sql){assert.match(sql,/AND version = \?/);return {bind(json,next,_actor,_date,_id,expected){return {async run(){if(current!==expected)return {meta:{changes:0}};current=next;stored=json;return {meta:{changes:1}};}};}};}};
  const result=await Promise.all(['a','b'].map(dataJson=>compareAndSaveFactorySnapshot(db,{dataJson,expectedVersion:3,actorId:'test',timestamp:'fixed'})));
  assert.deepEqual(result,[true,false]);
  assert.equal(stored,'a');assert.equal(current,4);
});
test('proforma and order slip are print-only projections',()=>{
  const draft={billNumber:'QT-1',orderNumber:'SO-1',paidAmount:500,items:[{qty:4}]};
  const original=JSON.stringify(draft);
  assert.equal(commercialPrintDocument(draft,'PROFORMA').billNumber,'QT-1');
  assert.equal(commercialPrintDocument(draft,'ORDER_SLIP').billNumber,'SO-1');
  assert.equal(commercialPrintDocument(draft,'ORDER_SLIP').paidAmount,0);
  assert.equal(JSON.stringify(draft),original);
});

test('server rejects a stale client posting gross payment but accepts the net settlement',()=>{
  const {store,contractor,job}=fixture();
  store.recordContractorAdjustment({contractorId:contractor.id,jobId:job.id,amount:600});
  const before=store.getState();
  const gross=structuredClone(before);
  const row=gross.contractJobs.find(x=>x.id===job.id);
  row.paidAmount=1200;row.status='SETTLED';
  gross.contractors.find(x=>x.id===contractor.id).balance=0;
  gross.contractorPayments.push({id:'dummy-gross',jobId:job.id,contractorId:contractor.id,amount:1200});
  assert.throws(()=>validateNewContractorPayments(before,gross),/payable balance/);
  store.payContractor({jobId:job.id,amount:600});
  assert.doesNotThrow(()=>validateNewContractorPayments(before,store.getState()));
});
