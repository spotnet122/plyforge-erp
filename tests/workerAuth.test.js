import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, signValue, verifyPassword, verifySignedValue } from '../worker/auth.js';
import { canApproveContractorPayout, canManageUsers, canWriteFactoryState, filterFactoryStateForUser } from '../worker/rbac.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { analyzeFactory } from '../src/utils/factoryInsights.js';

test('PBKDF2 password hashing verifies matching passwords and rejects tampered or short ones', async () => {
  await assert.rejects(() => hashPassword('short'));
  const { hash, salt } = await hashPassword('StrongPass#2026');
  assert.equal(await verifyPassword('StrongPass#2026', hash, salt), true);
  assert.equal(await verifyPassword('WrongPass#2026', hash, salt), false);
});

test('HMAC signed session tokens detect tampering', async () => {
  const secret = 'test-secret-key';
  const signed = await signValue('tok-123', secret);
  assert.equal(await verifySignedValue(signed, secret), 'tok-123');
  assert.equal(await verifySignedValue(`${signed}x`, secret), null);
  assert.equal(await verifySignedValue(signed, 'other-secret'), null);
});

test('Only two roles have operational access', () => {
  for (const role of [
    'OWNER',
    'OPERATOR',
    'SALES',
    'CONTRACTOR',
    'ACCOUNTS',
    'HR',
    'STORE',
    'QUALITY',
    'PRODUCTION',
    'PURCHASE',
    'ADMIN',
  ]) {
    const allowed = ['OWNER', 'OPERATOR'].includes(role);
    assert.equal(canWriteFactoryState(role), allowed);
    assert.equal(canManageUsers(role), role === 'OWNER');
    assert.equal(canApproveContractorPayout(role), allowed);
    const view = filterFactoryStateForUser(SEED_FACTORY_DATA, { role });
    if (role === 'OPERATOR') {
      assert.notEqual(view, SEED_FACTORY_DATA);
      assert.deepEqual(view.parties, SEED_FACTORY_DATA.parties);
      assert.equal(view.finishedProducts[0].prodCostPerSqFt, undefined);
    } else {
      assert.equal(view, role === 'OWNER' ? SEED_FACTORY_DATA : null);
    }
  }
});
test('analyzeFactory computes customer profit, cashflow and yield/rejection metrics', () => {
  const report = analyzeFactory(SEED_FACTORY_DATA);
  assert.ok(report.customers.length > 0);
  assert.ok(typeof report.metrics.yieldPct === 'number');
  assert.ok(typeof report.metrics.rejectionPct === 'number');
  assert.ok(typeof report.metrics.cashIn === 'number');
  assert.ok(typeof report.metrics.cashOut === 'number');
});

test('clean production factory state starts with zero demo records', async () => {
  const { FactoryStore } = await import('../src/services/factoryStore.js');
  const empty = createEmptyFactoryData();
  assert.deepEqual(empty.parties, []);
  assert.deepEqual(empty.suppliers, []);
  assert.deepEqual(empty.bills, []);
  assert.deepEqual(empty.contractors, []);
  assert.deepEqual(empty.rawMaterials, []);
  assert.deepEqual(empty.finishedProducts, []);
  const store = new FactoryStore(null);
  store.applyRemoteState(empty, 1);
  assert.deepEqual(store.getState().parties, []);
});
