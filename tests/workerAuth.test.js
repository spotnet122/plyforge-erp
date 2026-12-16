import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, signValue, verifyPassword, verifySignedValue } from '../worker/auth.js';
import { canManageUsers, canWriteFactoryState, filterFactoryStateForUser } from '../worker/rbac.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';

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

test('RBAC isolates contractor data and blocks contractor factory mutations', () => {
  assert.equal(canManageUsers('OWNER'), true);
  assert.equal(canManageUsers('ACCOUNTS'), false);
  assert.equal(canWriteFactoryState('CONTRACTOR'), false);
  assert.equal(canWriteFactoryState('SALES'), true);

  const scoped = filterFactoryStateForUser(SEED_FACTORY_DATA, { role: 'CONTRACTOR', contractorId: 'demo-ct-1' });
  assert.equal(scoped.contractors.length, 1);
  assert.equal(scoped.contractors[0].id, 'demo-ct-1');
  assert.ok(scoped.contractJobs.every((j) => j.contractorId === 'demo-ct-1'));
  assert.deepEqual(scoped.bills, []);
  assert.deepEqual(scoped.parties, []);
  assert.deepEqual(scoped.employees, []);
  assert.deepEqual(scoped.suppliers, []);
  assert.deepEqual(scoped.rawMaterials, []);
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
