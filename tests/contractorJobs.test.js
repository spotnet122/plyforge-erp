import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

function setup() {
  const store = new FactoryStore();
  store.importBackupJSON(JSON.stringify(SEED_FACTORY_DATA));
  const contractor = store.addContractor({ name: 'Test contractor', phone: '9876543210', ratePerSheet: 25 });
  return { store, contractor, raw: store.getState().rawMaterials[0], product: store.getState().finishedProducts[0] };
}

test('issue, receipt, rejection, approval and payment keep separate quantities and balances', () => {
  const { store, contractor, raw, product } = setup();
  const initialRaw = raw.stockQty;
  const initialFinished = product.sheetStock;
  const job = store.issueContractJob({
    contractorId: contractor.id, materials: [{ rawId: raw.id, qty: 10 }],
  });
  assert.equal(store.getState().rawMaterials[0].stockQty, initialRaw - 10);
  store.receiveContractJob({
    jobId: job.id,
    outputs: [{ productId: product.id, goodQty: 4, rejectedQty: 1 }],
    rawReturns: [{ rawId: raw.id, qty: 2 }],
    rawWaste: [{ rawId: raw.id, qty: 1 }],
  });
  assert.equal(store.getState().rawMaterials[0].stockQty, initialRaw - 8);
  assert.equal(store.getState().finishedProducts[0].sheetStock, initialFinished);
  const approved = store.approveContractJob(job.id);
  assert.equal(approved.charge, 100);
  assert.equal(approved.rawReturns[0].usedQty, 7);
  assert.equal(store.getState().finishedProducts[0].sheetStock, initialFinished + 4);
  assert.equal(store.getState().contractors[0].balance, 100);
  store.payContractor({ jobId: job.id, amount: 40 });
  assert.equal(store.getState().contractors[0].balance, 60);
  assert.throws(() => store.payContractor({ jobId: job.id, amount: 61 }), /balance/);
  store.payContractor({ jobId: job.id, amount: 60 });
  assert.equal(store.getState().contractJobs[0].status, 'SETTLED');
  assert.equal(store.getState().contractors[0].balance, 0);
});

test('invalid receipt leaves issued stock and job unchanged', () => {
  const { store, contractor, raw, product } = setup();
  const job = store.issueContractJob({ contractorId: contractor.id, materials: [{ rawId: raw.id, qty: 2 }] });
  const before = store.exportBackupJSON();
  assert.throws(() => store.receiveContractJob({
    jobId: job.id,
    outputs: [{ productId: product.id, goodQty: 1, rejectedQty: 0 }],
    rawReturns: [{ rawId: raw.id, qty: 2 }],
    rawWaste: [{ rawId: raw.id, qty: 1 }],
  }), /exceed/);
  assert.equal(store.exportBackupJSON(), before);
});
