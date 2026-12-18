import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, signValue, verifyPassword, verifySignedValue } from '../worker/auth.js';
import {
  canApproveContractorPayout,
  canManageUsers,
  canWriteFactoryState,
  filterFactoryStateForUser,
  mergeAuthorizedState,
} from '../worker/rbac.js';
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

test('RBAC isolates contractor data and blocks contractor factory mutations', () => {
  assert.equal(canManageUsers('OWNER'), true);
  assert.equal(canManageUsers('ACCOUNTS'), false);
  assert.equal(canApproveContractorPayout('OWNER'), true);
  assert.equal(canApproveContractorPayout('PRODUCTION'), false);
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

test('mergeAuthorizedState preserves hidden department slices when staff saves', () => {
  const merged = mergeAuthorizedState(
    SEED_FACTORY_DATA,
    { ...SEED_FACTORY_DATA, employees: [], suppliers: [], expenses: [], bills: [{ id: 'new-bill' }] },
    { role: 'SALES' }
  );
  assert.equal(merged.bills.length, 1);
  assert.equal(merged.bills[0].id, 'new-bill');
  assert.equal(merged.employees.length, SEED_FACTORY_DATA.employees.length);
  assert.equal(merged.suppliers.length, SEED_FACTORY_DATA.suppliers.length);
  assert.equal(merged.expenses.length, SEED_FACTORY_DATA.expenses.length);
  assert.throws(() => mergeAuthorizedState(SEED_FACTORY_DATA, SEED_FACTORY_DATA, { role: 'CONTRACTOR' }));
});

test('analyzeFactory computes customer profit, cashflow and yield/rejection metrics', () => {
  const report = analyzeFactory(SEED_FACTORY_DATA);
  assert.ok(report.customers.length > 0);
  assert.ok(typeof report.metrics.yieldPct === 'number');
  assert.ok(typeof report.metrics.rejectionPct === 'number');
  assert.ok(typeof report.metrics.cashIn === 'number');
  assert.ok(typeof report.metrics.cashOut === 'number');
});

test('public signup creates active OWNER first and holds subsequent staff signups pending Owner approval', async () => {
  const { default: worker } = await import('../worker/index.js');
  const users = [];
  const audits = [];
  const db = {
    prepare(sql) {
      const exec = (args = []) => ({
        async first() {
          if (sql.includes('SELECT COUNT(*) AS cnt FROM users')) return { cnt: users.length };
          if (sql.includes('SELECT id FROM users WHERE phone')) {
            return users.find((u) => u.phone === args[0] || (args[1] && u.email === args[2])) || null;
          }
          if (sql.includes('SELECT * FROM users WHERE')) {
            return users.find((u) => (args[0] && u.phone === args[0]) || (args[2] && u.email === args[2])) || null;
          }
          if (sql.includes('FROM factory_state')) return { id: 'main', data_json: JSON.stringify(createEmptyFactoryData()), version: 1, updated_at: 'now' };
          return null;
        },
        async run() {
          if (sql.startsWith('INSERT INTO users')) {
            users.push({
              id: args[0], name: args[1], phone: args[2], email: args[3],
              password_hash: args[4], password_salt: args[5], role: args[6],
              contractor_id: args[7], is_active: args[8],
              must_reset_password: 0, failed_attempts: 0, locked_until: 0,
            });
          } else if (sql.startsWith('INSERT INTO audit_logs')) {
            audits.push({ action: args[4] });
          }
          return { meta: { changes: 1 } };
        },
      });
      return { ...exec(), bind: (...args) => exec(args) };
    },
  };
  const env = { DB: db, SESSION_SECRET: 'test-secret', APP_ENV: 'production' };

  const ownerRes = await worker.fetch(new Request('https://ssm.example/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Factory Owner', phone: '9800000001', password: 'OwnerPass#123' }),
  }), env);
  assert.equal(ownerRes.status, 201);
  const ownerJson = await ownerRes.json();
  assert.equal(ownerJson.user.role, 'OWNER');
  assert.match(ownerRes.headers.get('Set-Cookie') || '', /plyforge_session=/);

  // Subsequent signup cannot self-assign OWNER and starts pending approval with no session cookie
  const badRoleRes = await worker.fetch(new Request('https://ssm.example/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Rogue', phone: '9800000002', role: 'OWNER', password: 'StaffPass#123' }),
  }), env);
  assert.equal(badRoleRes.status, 400);

  const staffRes = await worker.fetch(new Request('https://ssm.example/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Sales Rep', phone: '9800000002', role: 'SALES', password: 'StaffPass#123' }),
  }), env);
  assert.equal(staffRes.status, 201);
  const staffJson = await staffRes.json();
  assert.equal(staffJson.pendingApproval, true);
  assert.equal(staffRes.headers.get('Set-Cookie'), null);

  // Pending user cannot enter until Owner activates them
  const loginPendingRes = await worker.fetch(new Request('https://ssm.example/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '9800000002', password: 'StaffPass#123' }),
  }), env);
  assert.equal(loginPendingRes.status, 403);

  // After Owner activates the user, sign-in succeeds and issues cookie
  users[1].is_active = 1;
  const loginApprovedRes = await worker.fetch(new Request('https://ssm.example/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: '9800000002', password: 'StaffPass#123' }),
  }), env);
  assert.equal(loginApprovedRes.status, 200);
  const approvedJson = await loginApprovedRes.json();
  assert.equal(approvedJson.user.role, 'SALES');
  assert.match(loginApprovedRes.headers.get('Set-Cookie') || '', /plyforge_session=/);
  assert.ok(audits.some((a) => a.action === 'USER_SIGNUP_REQUEST'));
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
