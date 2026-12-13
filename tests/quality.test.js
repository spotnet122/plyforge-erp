import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';

test('rejected contractor sheets are classified once and recovered only after rework', () => {
  const store = new FactoryStore();
  const job = store.getState().contractJobs.find((item) => item.id === 'demo-job-approved');
  const productId = 'fp2';
  const before = store.getState().finishedProducts.find((item) => item.id === productId).sheetStock;
  const record = store.classifyRejectedGoods({ jobId: job.id, productId, qty: 1, outcome: 'REWORK', reason: 'Edge damage' });
  assert.throws(() => store.classifyRejectedGoods({ jobId: job.id, productId, qty: 1, outcome: 'SCRAP', reason: 'Duplicate' }), /exceeds/);
  assert.equal(store.getState().finishedProducts.find((item) => item.id === productId).sheetStock, before);
  assert.throws(() => store.completeRework({ dispositionId: record.id, recoveredQty: 2, scrapQty: 0 }), /must equal/);
  store.completeRework({ dispositionId: record.id, recoveredQty: 1, scrapQty: 0, additionalCost: 100 });
  assert.equal(store.getState().finishedProducts.find((item) => item.id === productId).sheetStock, before + 1);
  assert.throws(() => store.completeRework({ dispositionId: record.id, recoveredQty: 1, scrapQty: 0 }), /open rework/);
});
