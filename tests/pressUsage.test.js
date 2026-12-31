import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { todayISO } from '../src/utils/plywoodMath.js';
import { normalizePressUsage } from '../src/utils/pressUsage.js';
import { validateBackupIntegrity } from '../src/utils/backupIntegrity.js';
import { contractorSettlement } from '../src/utils/handover.js';

const date = todayISO();
const rounds = [
  { machine:'Press 1', start:date+'T08:00', end:date+'T08:30' },
  { machine:'Press 1', start:date+'T08:30', end:date+'T09:15' },
];
function fixture() {
  const store = new FactoryStore();
  store.importBackupJSON(JSON.stringify(SEED_FACTORY_DATA));
  const contractor = store.addContractor({name:'Press test contractor',phone:'9876543210',ratePerSheet:25});
  const raw = store.getState().rawMaterials[0];
  const sku = store.getState().finishedProducts[0];
  const job = store.issueContractJob({contractorId:contractor.id,process:'DIRECT',materials:[{rawId:raw.id,qty:10}]});
  return {store,job,sku,raw,payload:{jobId:job.id,outputs:[{productId:sku.id,goodQty:4,rejectedQty:1}],rawUsed:{[raw.id]:7},rawReturns:[{rawId:raw.id,qty:2}],rawWaste:[{rawId:raw.id,qty:1}]}};
}
test('optional rounds preserve financial and inventory parity through approval and settlement',()=>{
  const {store,job,payload}=fixture();
  const base=store.exportBackupJSON();
  const without=store.receiveContractJob(payload);
  store.approveContractJob(job.id);
  store.payContractor({jobId:job.id,amount:100});
  const noRoundsState=store.getState();
  store.importBackupJSON(base);
  const withRounds=store.receiveContractJob({...payload,pressUsageRounds:rounds});
  assert.deepEqual(withRounds.pressUsageRounds.map(r=>r.durationMinutes),[30,45]);
  assert.equal(withRounds.charge,without.charge);
  assert.equal(withRounds.pressRuns,undefined);
  store.approveContractJob(job.id);
  store.payContractor({jobId:job.id,amount:100});
  const state=store.getState();
  for(const key of ['rawMaterials','finishedProducts','contractors']) assert.deepEqual(state[key],noRoundsState[key]);
  assert.equal(contractorSettlement(state,state.contractJobs.find(j=>j.id===job.id)).payable,0);
  assert.deepEqual(state.contractJobs.find(j=>j.id===job.id).pressUsageRounds,withRounds.pressUsageRounds);
  const backup=store.exportBackupJSON();
  const restored=new FactoryStore();
  restored.importBackupJSON(backup);
  assert.deepEqual(restored.getState().contractJobs.find(j=>j.id===job.id).pressUsageRounds,withRounds.pressUsageRounds);
  const corrupted=JSON.parse(backup);
  corrupted.contractJobs.find(j=>j.id===job.id).pressUsageRounds[0].durationMinutes=1;
  assert.throws(()=>validateBackupIntegrity(corrupted),/pressUsageRounds/);
});
test('invalid round rejected atomically, then an empty optional row can be submitted',()=>{
  const {store,payload}=fixture(), before=store.exportBackupJSON();
  for(const pressUsageRounds of [[{start:date+'T08:00'}],[{start:date+'T09:00',end:date+'T08:00'}],[...rounds,{machine:'press 1',start:date+'T08:05',end:date+'T08:10'}],null]){
    assert.throws(()=>store.receiveContractJob({...payload,pressUsageRounds}),/press round/i);
    assert.equal(store.exportBackupJSON(),before);
  }
  assert.equal(store.receiveContractJob({...payload,pressUsageRounds:[{machine:'',start:'',end:''}]}).pressUsageRounds,undefined);
});
test('IST timings support midnight, reject malformed and out-of-range dates',()=>{
  assert.equal(normalizePressUsage([{start:'2026-12-29T23:40',end:'2026-12-30T00:15'}],'2026-12-29','2026-12-30')[0].durationMinutes,35);
  for(const row of [{start:'2026-02-30T09:00',end:'2026-03-01T09:30'},{start:'2026-12-28T09:00',end:'2026-12-29T09:30'},{start:'2026-12-30T09:00',end:'2026-12-31T09:30'}]){
    assert.throws(()=>normalizePressUsage([row],'2026-12-29','2026-12-30'),/valid start and end/);
  }
});
