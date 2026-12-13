import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';

test('stock corrections require a reason and preserve before and after values', () => {
  const store = new FactoryStore();
  const product = store.getState().finishedProducts[0];
  assert.throws(() => store.adjustFinishedStock(product.id, -1, ''), /reason/);
  assert.throws(() => store.adjustFinishedStock(product.id, -product.sheetStock - 1, 'Count'), /negative/);
  assert.equal(store.getState().finishedProducts[0].sheetStock, product.sheetStock);
  const adjustment = store.adjustFinishedStock(product.id, -2, 'Physical count');
  assert.equal(adjustment.before, product.sheetStock);
  assert.equal(adjustment.after, product.sheetStock - 2);
  assert.equal(store.getState().stockAdjustments[0].reason, 'Physical count');
});
