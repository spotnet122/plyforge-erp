import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { parseCookies, verifyPassword } from '../worker/auth.js';
import { flattenFactoryState, isRowStorageMarker, reassembleFactoryState, loadFactorySnapshot, saveChunkedBackup } from '../worker/factorySnapshot.js';
import { documentSales, salesBreakdown } from '../src/utils/finance.js';
import { FactoryStore } from '../src/services/factoryStore.js';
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

test('setup key mismatch, password bounds, forgot cooldown, reset role guard, logout audit, and operator reactivation', async () => {
  const env = makeEnv();
  const owner = client(env);
  const op = client(env);

  const badSetup = await owner('auth/setup', {
    name: 'Owner',
    phone: '9000000001',
    email: OWNER_EMAIL,
    password: 'StrongPassword#1',
    setupKey: 'wrong-key',
  });
  assert.equal(badSetup.status, 403);

  await owner('auth/setup', {
    name: 'Owner',
    phone: '9000000001',
    email: OWNER_EMAIL,
    password: 'StrongPassword#1',
    setupKey: 'local-fixture-key',
  });

  // Public inquiry length caps clamp oversized fields
  const longInq = await owner('public/inquiries', {
    name: 'N'.repeat(300),
    phone: '9876543210',
    city: 'C'.repeat(200),
    note: 'T'.repeat(1000),
  });
  assert.equal(longInq.status, 201);
  const savedInq = env.sql.prepare('SELECT name, city, note FROM inquiries WHERE number = ?').get(longInq.inquiry.number);
  assert.equal(savedInq.name.length, 120);
  assert.equal(savedInq.city.length, 80);
  assert.equal(savedInq.note.length, 500);

  // Create operator, test PATCH 400 on invalid body, suspend, then reactivate resets lockout + forces password change
  const opCreated = await owner('users', {
    name: 'Operator',
    phone: '9000000002',
    email: 'operator@example.com',
    password: 'TempPassword#1',
    role: 'OPERATOR',
  });
  assert.equal(opCreated.status, 201);
  assert.equal((await owner(`users/${opCreated.id}`, { role: 'OPERATOR', isActive: 'yes' }, 'PATCH')).status, 400);
  assert.equal((await owner(`users/${opCreated.id}`, { role: 'OPERATOR', isActive: false }, 'PATCH')).status, 200);
  env.sql.prepare('UPDATE users SET must_reset_password = 0, failed_attempts = 4, locked_until = ? WHERE id = ?').run(Date.now() + 60000, opCreated.id);
  assert.equal((await owner(`users/${opCreated.id}`, { role: 'OPERATOR', isActive: true }, 'PATCH')).status, 200);
  const opRow = env.sql.prepare('SELECT must_reset_password, failed_attempts, locked_until FROM users WHERE id = ?').get(opCreated.id);
  assert.equal(opRow.must_reset_password, 1);
  assert.equal(opRow.failed_attempts, 0);
  assert.equal(opRow.locked_until, 0);

  // change-password rejects >128 chars; valid reset clears flag and allows factory access
  await op('auth/login', { identifier: '9000000002', password: 'TempPassword#1' });
  assert.equal((await op('factory/state')).status, 403);
  assert.equal((await op('auth/change-password', { newPassword: 'x'.repeat(129) })).status, 400);
  assert.equal((await op('auth/change-password', { newPassword: 'OperatorPassword#1' })).status, 200);
  assert.equal((await op('auth/me')).user.mustResetPassword, false);
  assert.equal((await op('factory/state')).status, 200);
  assert.equal((await op('factory/records?kind=lots')).status, 403);
  const version = (await op('factory/version')).version;
  for (const [name, args] of [
    ['updateSettings', [{ factoryName: 'Hacked' }]],
    ['deleteExpense', ['missing', 'remove']],
    ['voidBill', ['missing', 'cancel']],
    ['cancelSalesOrder', ['missing', 'cancel']],
    ['cancelPurchaseOrder', ['missing']],
    ['cancelShipment', [{ billId: 'missing', shipmentId: 'missing', reason: 'cancel' }]],
    ['cancelChallan', [{ id: 'missing', reason: 'cancel' }]],
    ['adjustFinishedStock', ['missing', -5, 'tamper']],
    ['updateFinishedRate', ['missing', 1]],
    ['correctPaidShift', [{ payoutId: 'missing' }]],
    ['settlePayrollCorrection', [{ payoutId: 'missing' }]],
    ['saveCEOAction', [{ title: 'CEO' }]],
  ]) {
    const blocked = await op('factory/state', {
      expectedVersion: version,
      command: { id: crypto.randomUUID(), name, args },
    }, 'PUT');
    assert.equal(blocked.status, 403, `OPERATOR must be blocked from ${name}`);
  }
  // Daily entry commands including expenses/cash stay allowed for OPERATOR (400 business check, not 403)
  for (const [name, args] of [
    ['addExpense', [{ amount: 50, title: 'Tea' }]],
    ['recordCash', [{ amount: 100, date: '2026-12-30', kind: 'Opening cash', note: 'Start' }]],
  ]) {
    const allowed = await op('factory/state', {
      expectedVersion: (await op('factory/version')).version,
      command: { id: crypto.randomUUID(), name, args },
    }, 'PUT');
    assert.equal(allowed.status, 200, `OPERATOR must be allowed to run ${name}`);
  }

  // forgot-password enforces 60s cooldown (only 1 reset row created)
  await owner('auth/forgot-password', { identifier: OWNER_EMAIL });
  await owner('auth/forgot-password', { identifier: OWNER_EMAIL });
  const resets = env.sql.prepare('SELECT COUNT(*) AS cnt FROM password_resets WHERE created_by = ?').get('self');
  assert.equal(resets.cnt, 1);

  // reset-password rejects legacy role and logs PASSWORD_RESET for valid reset
  const tok = await owner(`users/${opCreated.id}/reset-token`, {});
  assert.equal(tok.status, 200);
  env.sql.prepare('UPDATE users SET role = ? WHERE id = ?').run('SALES', opCreated.id);
  assert.equal((await op('auth/reset-password', { code: tok.resetCode, newPassword: 'NewPassword#2' })).status, 400);
  env.sql.prepare('UPDATE users SET role = ? WHERE id = ?').run('OPERATOR', opCreated.id);
  assert.equal((await op('auth/reset-password', { code: tok.resetCode, newPassword: 'NewPassword#2' })).status, 200);
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'PASSWORD_RESET'").get().cnt, 1);

  // logout records audit log
  await owner('auth/logout', {});
  assert.equal(env.sql.prepare("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'LOGOUT'").get().cnt, 1);
});

test('manual backup cap, restore reserved-key guard, snapshot row guard, and void credit note filtering', async () => {
  const env = makeEnv();
  const owner = client(env);
  await owner('auth/setup', {
    name: 'Owner',
    phone: '9000000001',
    email: OWNER_EMAIL,
    password: 'StrongPassword#1',
    setupKey: 'local-fixture-key',
  });

  // 27 manual backups prune down to 25
  for (let i = 0; i < 27; i++) {
    const res = await owner('backups', {});
    assert.equal(res.status, 201);
  }
  const manualCount = env.sql.prepare("SELECT COUNT(*) AS cnt FROM factory_backups WHERE reason = 'Manual Cloud Backup'").get().cnt;
  assert.equal(manualCount, 25);

  // Restore rejects backup with reserved _pfPages key
  const badState = { ...createEmptyFactoryData(), _pfPages: { bad: 1 } };
  await saveChunkedBackup(env.DB, {
    id: 'bad-bak',
    version: 1,
    createdBy: 'test',
    reason: 'Corrupt',
    stateData: badState,
    createdAt: new Date().toISOString(),
  });
  const currentVersion = (await owner('factory/version')).version;
  const restoreBad = await owner('backups/restore', { backupId: 'bad-bak', expectedVersion: currentVersion });
  assert.equal(restoreBad.status, 400);

  // isRowStorageMarker requires prefix; flattenFactoryState enforces 1.9 MB row cap
  assert.equal(isRowStorageMarker('{"note":"{\\"__storage\\":\\"rows\\"}"}'), false);
  assert.equal(isRowStorageMarker('{"__storage":"rows","writeToken":"abc"}'), true);
  const huge = createEmptyFactoryData();
  huge.expenses = [{ id: 'e1', note: 'a'.repeat(1950000) }];
  assert.throws(() => flattenFactoryState(huge), (err) => err?.status === 413);

  // loadFactorySnapshot cold-start is idempotent on empty DB
  const coldEnv = makeEnv();
  const [s1, s2] = await Promise.all([loadFactorySnapshot(coldEnv.DB), loadFactorySnapshot(coldEnv.DB)]);
  assert.equal(s1.version, 1);
  assert.equal(s2.version, 1);

  // documentSales and salesBreakdown ignore VOID credit notes
  const bills = [{ billNumber: 'G-1', date: '2026-12-22', status: 'PAID', grandTotal: 1180, subTaxable: 1000, loadingCharges: 0, freightCharges: 0 }];
  const cns = [
    { origBillNumber: 'G-1', date: '2026-12-22', status: 'ACTIVE', grandTotal: 118, subTaxable: 100, returnedCharges: 0 },
    { origBillNumber: 'G-1', date: '2026-12-22', status: 'VOID', grandTotal: 590, subTaxable: 500, returnedCharges: 0 },
  ];
  assert.equal(documentSales(bills, cns).net, 1062);
  assert.equal(salesBreakdown(bills, cns).total, 900);

  // Strict Indian mobile validation applies to public inquiries, auth setup, users, and addInquiry
  const store = new FactoryStore(null, { emptyOnInit: true });
  for (const badPhone of ['0000000000', '9999999999', '1234567890', '98xx76543210']) {
    assert.equal((await owner('public/inquiries', { name: 'Bad', phone: badPhone })).status, 400);
    assert.throws(() => store.addInquiry({ name: 'Bad', phone: badPhone }));
  }
  assert.equal((await owner('public/inquiries', { name: 'Good', phone: '+91 98765 43210' })).status, 201);
});
