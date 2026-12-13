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
  assert.equal(store.getState().contractors.find((item) => item.id === contractor.id).balance, 100);
  store.payContractor({ jobId: job.id, amount: 40 });
  assert.equal(store.getState().contractors.find((item) => item.id === contractor.id).balance, 60);
  assert.throws(() => store.payContractor({ jobId: job.id, amount: 61 }), /balance/);
  store.payContractor({ jobId: job.id, amount: 60 });
  assert.equal(store.getState().contractJobs.find((item) => item.id === job.id).status, 'SETTLED');
  assert.equal(store.getState().contractors.find((item) => item.id === contractor.id).balance, 0);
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

test('contractor demo covers all stages with reconciled materials and payments', () => {
  const data = SEED_FACTORY_DATA;
  assert.deepEqual(data.contractJobs.map((job) => job.status), ['ISSUED', 'RECEIVED', 'APPROVED', 'SETTLED']);
  for (const job of data.contractJobs) {
    const contractor = data.contractors.find((item) => item.id === job.contractorId);
    assert.ok(contractor);
    for (const material of job.materials) {
      assert.ok(data.rawMaterials.some((item) => item.id === material.rawId));
      const account = job.rawReturns.find((item) => item.rawId === material.rawId);
      if (job.status !== 'ISSUED') {
        assert.ok(account);
        assert.equal(account.returnedQty + account.usedQty + account.wasteQty, material.qty);
      }
    }
    for (const output of job.outputs) {
      assert.ok(data.finishedProducts.some((item) => item.id === output.productId));
    }
    assert.equal(job.charge, job.outputs.reduce((sum, item) => sum + item.goodQty, 0) * contractor.ratePerSheet);
    assert.equal(job.paidAmount, data.contractorPayments.filter((item) => item.jobId === job.id).reduce((sum, item) => sum + item.amount, 0));
  }
  for (const contractor of data.contractors) {
    const balance = data.contractJobs.filter((job) => job.contractorId === contractor.id && ['APPROVED', 'SETTLED'].includes(job.status))
      .reduce((sum, job) => sum + job.charge - job.paidAmount, 0);
    assert.equal(contractor.balance, balance);
  }
});

test('contractor demo can be loaded into an existing empty contractor ledger once', () => {
  const store = new FactoryStore();
  const empty = structuredClone(SEED_FACTORY_DATA);
  empty.contractors = [];
  empty.contractJobs = [];
  empty.contractorPayments = [];
  empty.qualityDispositions = [];
  store.importBackupJSON(JSON.stringify(empty));
  store.loadContractorDemoData();
  assert.equal(store.getState().contractJobs.length, 4);
  assert.equal(store.getState().contractorPayments.length, 2);
  assert.equal(store.getState().qualityDispositions.length, 2);
  assert.throws(() => store.loadContractorDemoData(), /only before/);
  const received = store.receiveContractJob({
    jobId: 'demo-job-issued',
    outputs: [{ productId: 'fp1', goodQty: 25, rejectedQty: 1 }],
    rawReturns: [{ rawId: 'rm2', qty: 20 }, { rawId: 'rm3', qty: 5 }],
    rawWaste: [{ rawId: 'rm2', qty: 5 }, { rawId: 'rm3', qty: 2 }],
  });
  assert.equal(received.status, 'RECEIVED');
  assert.equal(store.approveContractJob(received.id).status, 'APPROVED');
});
