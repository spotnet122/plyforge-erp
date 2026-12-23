import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { parseCookies, verifyPassword } from '../worker/auth.js';
import { flattenFactoryState, reassembleFactoryState } from '../worker/factorySnapshot.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { makeEnv, client } from './localD1.js';

const OWNER_EMAIL = 'authorized-owner@example.com';

test('OWNER_EMAIL secret pins the OWNER seat across setup, login, session, and reset', async () => {
  const env = makeEnv();
  env.OWNER_EMAIL = OWNER_EMAIL;
  const anon = client(env);
  const owner = client(env);
  const op = client(env);

  // Wrong owner email blocked at setup
  const bad = await anon('auth/setup', {
    name: 'Wrong Owner',
    phone: '9000000001',
    email: 'other@example.com',
    password: 'StrongPassword#1',
    setupKey: 'local-fixture-key',
  });
  assert.equal(bad.status, 403);

  // Matching owner email succeeds
  const ok = await owner('auth/setup', {
    name: 'Real Owner',
    phone: '9000000001',
    email: OWNER_EMAIL,
    password: 'StrongPassword#1',
    setupKey: 'local-fixture-key',
  });
  assert.equal(ok.status, 201);

  // Public signup stays closed
  const signup = await anon('auth/signup', { name: 'X', phone: '9999999999', password: 'StrongPassword#1' });
  assert.equal(signup.status, 403);

  // Owner can still create and manage the single operator (different email)
  const opCreated = await owner('users', {
    name: 'Operator',
    phone: '9000000002',
    email: 'operator@example.com',
    password: 'TempPassword#1',
    role: 'OPERATOR',
  });
  assert.equal(opCreated.status, 201);
  const opLogin = await op('auth/login', { identifier: '9000000002', password: 'TempPassword#1' });
  assert.equal(opLogin.status, 200);
  assert.equal(opLogin.user.mustResetPassword, true);

  // If DB owner email is tampered to mismatch OWNER_EMAIL, login and session fail
  env.sql.prepare('UPDATE users SET email = ? WHERE role = ?').run('tampered@example.com', 'OWNER');
  const blockedLogin = await anon('auth/login', { identifier: '9000000001', password: 'StrongPassword#1' });
  assert.equal(blockedLogin.status, 403);
  const blockedSession = await owner('auth/me');
  assert.equal(blockedSession.status, 401);
});

test('CSRF origin guard, malformed cookies, body caps, HSTS/CSP, and backup restore null guard work', async () => {
  const env = makeEnv();
  const owner = client(env);
  await owner('auth/setup', {
    name: 'Owner',
    phone: '9000000001',
    email: OWNER_EMAIL,
    password: 'StrongPassword#1',
    setupKey: 'local-fixture-key',
  });

  // Malformed cookie never crashes with 500
  assert.deepEqual({ ...parseCookies('plyforge_session=%ZZ; good=1') }, { good: '1' });
  const badCookieRes = await worker.fetch(new Request('https://local.example/api/auth/me', {
    headers: { Cookie: 'plyforge_session=%ZZ' },
  }), env);
  assert.equal(badCookieRes.status, 401);

  // Cross-origin mutating request blocked with 403
  const csrfRes = await worker.fetch(new Request('https://local.example/api/auth/logout', {
    method: 'POST',
    headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    body: '{}',
  }), env);
  assert.equal(csrfRes.status, 403);

  // Security headers present on JSON API
  const healthRes = await worker.fetch(new Request('https://local.example/api/health'), env);
  assert.match(healthRes.headers.get('strict-transport-security') || '', /max-age=31536000/);
  assert.match(healthRes.headers.get('content-security-policy') || '', /default-src 'none'/);

  // Oversized unauthenticated inquiry payload rejected with 413
  const bigRes = await worker.fetch(new Request('https://local.example/api/public/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'A', phone: '9876543210', note: 'x'.repeat(40000) }),
  }), env);
  assert.equal(bigRes.status, 413);

  // Non-JSON content-type rejected with 415
  const wrongCt = await worker.fetch(new Request('https://local.example/api/public/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: 'hello',
  }), env);
  assert.equal(wrongCt.status, 415);

  // Null/invalid backup restore body returns 400 (not 500)
  const badRestore = await owner('backups/restore', { backupId: 'x' }, 'POST');
  assert.equal(badRestore.status, 400);

  // Public inquiry handles NaN qty safely
  const nanInq = await worker.fetch(new Request('https://local.example/api/public/inquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Dealer', phone: '9876543210', qty: 'not-a-number' }),
  }), env);
  assert.equal(nanInq.status, 201);
  assert.equal((await nanInq.json()).inquiry.qty, 0);

  // verifyPassword handles missing user / invalid password safely
  assert.equal(await verifyPassword('   ', 'abc', 'def'), false);
  assert.equal(await verifyPassword('ValidPass1!', '', ''), false);
});

test('__singleton__ item ID and prototype keys are safely handled in factorySnapshot', () => {
  const state = createEmptyFactoryData();
  state.bills = [
    { id: '__singleton__', billNumber: 'B-S' },
    { id: 'b-2', billNumber: 'B-2' },
  ];
  const flat = flattenFactoryState(state);
  const rows = [];
  for (const [collection, colMap] of flat) {
    for (const [record_id, entry] of colMap) {
      rows.push({ collection, record_id, sort_index: entry.sortIndex, data_json: entry.dataJson });
    }
  }
  const { data } = reassembleFactoryState(rows);
  assert.equal(Array.isArray(data.bills), true);
  assert.equal(data.bills.length, 2);
  assert.equal(data.bills[0].billNumber, 'B-S');

  assert.throws(() => flattenFactoryState({ ...state, ['__proto__']: { x: 1 } }));
});

test('lockout resets failed_attempts after expiry instead of permanently re-locking on 1 miss', async () => {
  const env = makeEnv();
  const anon = client(env);
  await anon('auth/setup', {
    name: 'Owner',
    phone: '9000000001',
    email: OWNER_EMAIL,
    password: 'StrongPassword#1',
    setupKey: 'local-fixture-key',
  });
  for (let i = 0; i < 5; i++) {
    await anon('auth/login', { identifier: '9000000001', password: 'WrongPassword!' });
  }
  const locked = await anon('auth/login', { identifier: '9000000001', password: 'StrongPassword#1' });
  assert.equal(locked.status, 429);

  // Expire lock window
  env.sql.prepare('UPDATE users SET locked_until = ?').run(Date.now() - 1000);
  const oneMiss = await anon('auth/login', { identifier: '9000000001', password: 'WrongPassword!' });
  assert.equal(oneMiss.status, 401);
  const row = env.sql.prepare('SELECT failed_attempts, locked_until FROM users WHERE phone = ?').get('9000000001');
  assert.equal(row.failed_attempts, 1);
  assert.equal(row.locked_until, 0);
});
