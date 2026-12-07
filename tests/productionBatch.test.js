import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { factoryStore } from '../src/services/factoryStore.js';

const batch = {
  productId: 'primary', bGradeProductId: 'secondary', aGradeSheets: 2, bGradeSheets: 1,
  coreId: 'veneer', coreUsed: 10, faceId: 'veneer', faceUsed: 3,
  glueId: 'resin', glueUsedKg: 0.5, otherCost: 7,
};

beforeEach(() => {
  const data = JSON.parse(factoryStore.exportBackupJSON());
  data.rawMaterials = [
    { id: 'veneer', name: 'Veneer', stockQty: 13, unit: 'Sheets', avgCost: 24 },
    { id: 'resin', name: 'Resin', stockQty: 5, unit: 'Kg', avgCost: 20 },
  ];
  data.finishedProducts = ['primary', 'secondary'].map((id) => ({
    id, name: id, thickness: '18mm', sizeId: '8x4', sqftPerSheet: 32, sheetStock: 0,
  }));
  data.productionBatches = [];
  factoryStore.importBackupJSON(JSON.stringify(data));
});

test('charges and deducts combined usage, allowing the exact stock available', () => {
  const created = factoryStore.logProductionBatch(batch);
  const state = factoryStore.getState();
  assert.deepEqual(state.rawMaterials.map((item) => item.stockQty), [0, 4.5]);
  assert.equal(created.totalBatchCost, 329);
  assert.equal(created.costPerSheet, 110);
  assert.deepEqual(state.finishedProducts.map((item) => item.sheetStock), [2, 1]);
  assert.deepEqual(state.productionBatches, [created]);
});

test('permits ignoring B-grade stock and omitting an unused material', () => {
  const created = factoryStore.logProductionBatch({
    ...batch, bGradeProductId: '', faceId: '', faceUsed: 0,
  });
  assert.equal(created.bGradeSheets, 1);
  assert.equal(created.totalBatchCost, 257);
  assert.deepEqual(factoryStore.getState().finishedProducts.map((item) => item.sheetStock), [2, 0]);
});

for (const [description, changes, error] of [
  ['combined consumption exceeds available stock', { faceUsed: 4 }, /Veneer needs 14/],
  ['a later material is short', { glueUsedKg: 6 }, /Resin needs 6/],
  ['a consumed raw material is unknown', { glueId: 'missing' }, /raw material for glue/],
  ['the target A-grade product is unknown', { productId: 'missing' }, /target A-grade/],
  ['the selected B-grade route is unknown', { bGradeProductId: 'missing' }, /B-grade product/],
  ['a quantity is invalid', { coreUsed: 'invalid' }, /core quantity/],
]) {
  test(`rejects the entire batch when ${description}`, () => {
    const before = factoryStore.exportBackupJSON();
    assert.throws(() => factoryStore.logProductionBatch({ ...batch, ...changes }), error);
    assert.equal(factoryStore.exportBackupJSON(), before);
  });
}
