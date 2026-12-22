import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmedStockRate, receiptDateException } from '../src/utils/stockRateEntry.js';
import { FactoryStore } from '../src/services/factoryStore.js';

test('an empty, zero, overly precise or invalid stock rate cannot be confirmed', () => {
  for (const value of ['', ' ', undefined, null, 0, '0.00', '-1', 'NaN', 'Infinity', '1.001']) {
    assert.throws(() => confirmedStockRate(value, 100, 100), /positive sale rate/);
  }
  assert.equal(confirmedStockRate('91.50', 100, 100), 91.5);
  assert.equal(confirmedStockRate('0.01'), 0.01);
  assert.throws(() => confirmedStockRate('110', 100, 120), /has changed/);
});

test('even a direct rate update cannot silently make the old sale rate zero', () => {
  const store = new FactoryStore();
  const product = store.getState().finishedProducts[0];
  for (const value of ['', ' ', undefined, null, 0, -1, 'NaN', 'Infinity']) {
    assert.throws(() => store.updateFinishedRate(product.id, value));
    assert.equal(store.getState().finishedProducts.find((p) => p.id === product.id).ratePerSqFt, product.ratePerSqFt);
  }
  store.updateFinishedRate(product.id, 91.5);
  assert.equal(store.getState().finishedProducts.find((p) => p.id === product.id).ratePerSqFt, 91.5);
});

test('an actual early purchase receipt needs an explicit explanation, not a silent exception', () => {
  assert.throws(() => receiptDateException('', '2026-12-24'), /receipt date/);
  assert.throws(() => receiptDateException('2026-12-22', '2026-12-24', '   '), /predates/);
  assert.equal(receiptDateException('2026-12-22', '2026-12-24', ' Order entered after arrival '), 'Order entered after arrival');
  assert.equal(receiptDateException('2026-12-24', '2026-12-24', 'old reason'), '');
  assert.equal(receiptDateException('2026-12-25', '2026-12-24', 'old reason'), '');
  assert.equal(receiptDateException('2026-12-22', '', 'old reason'), '');
});
