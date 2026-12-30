import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.js';
import { INQUIRY_LIMITS, submitPublicInquiry } from '../worker/publicInquiries.js';
import { makeEnv, client } from './localD1.js';

const sample = { name: 'Synthetic Buyer', phone: '9000000771', city: 'Fixture City', product: 'Flush Door', grade: 'Standard', size: '8x4', qty: 3, note: 'Test' };
function request(ip = '192.0.2.1', forwardedIp = '203.0.113.1') {
  return new Request('https://local.example/api/public/inquiries', {
    method: 'POST', headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip, 'X-Forwarded-For': forwardedIp },
    body: JSON.stringify(sample),
  });
}
function submit(env, changes = {}, ip, forwardedIp) {
  return submitPublicInquiry(env, { ...sample, ...changes, date: '2026-12-30', id: crypto.randomUUID() }, request(ip, forwardedIp));
}
function count(env, table) { return env.sql.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n; }

test('concurrent identical public enquiries create one receipt and one persisted request', async () => {
  const env = makeEnv();
  const results = await Promise.all(Array.from({ length: 12 }, () => submit(env)));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 200).length, 11);
  assert.equal(new Set(results.map((r) => r.body.inquiry.number)).size, 1);
  assert.equal(count(env, 'inquiries'), 1);
  assert.equal(count(env, 'public_inquiry_requests'), 1);
  const different = await submit(env, { qty: 4 });
  assert.equal(different.status, 201);
  assert.notEqual(different.body.inquiry.number, results[0].body.inquiry.number);
  const replay = await submit(env, { name: ' SYNTHETIC   buyer ', city: 'fixture city' }, '192.0.2.2');
  assert.equal(replay.status, 200);
  assert.equal(replay.body.inquiry.number, results[0].body.inquiry.number);
  assert.equal(count(env, 'inquiries'), 2);
  const guardRows = JSON.stringify(env.sql.prepare('SELECT * FROM public_inquiry_requests').all());
  for (const raw of ['192.0.2.1', '203.0.113.1', sample.phone, sample.name]) assert.ok(!guardRows.includes(raw));
  env.sql.close();
});

test('phone and IP quotas are atomic and persisted; duplicates do not consume another slot', async () => {
  const env = makeEnv();
  const phoneGroup = await Promise.all(Array.from({ length: INQUIRY_LIMITS.perPhone + 4 }, (_, i) =>
    submit(env, { qty: i + 1 }, '192.0.2.' + (i + 1))
  ));
  assert.equal(phoneGroup.filter((x) => x.status === 201).length, INQUIRY_LIMITS.perPhone);
  assert.equal(phoneGroup.filter((x) => x.status === 429).length, 4);
  const successfulIndex = phoneGroup.findIndex((r) => r.status === 201);
  assert.equal((await submit(env, { qty: successfulIndex + 1 }, '198.51.100.1')).status, 200);
  const acceptedPhoneReplayCount = count(env, 'inquiries');
  assert.equal(acceptedPhoneReplayCount, INQUIRY_LIMITS.perPhone);

  const ipGroup = await Promise.all(Array.from({ length: INQUIRY_LIMITS.perIp + 4 }, (_, i) =>
    submit(env, { phone: '900001' + String(i).padStart(4, '0') }, '198.51.100.2', '203.0.113.' + i)
  ));
  assert.equal(ipGroup.filter((x) => x.status === 201).length, INQUIRY_LIMITS.perIp);
  assert.equal(ipGroup.filter((x) => x.status === 429).length, 4);
  assert.equal(count(env, 'inquiries'), INQUIRY_LIMITS.perPhone + INQUIRY_LIMITS.perIp);
  assert.equal((await submit(env, { phone: '9000090001' }, '198.51.100.3')).status, 201);
  env.sql.close();
});

test('distributed accepted submissions respect the global cap', async () => {
  const env = makeEnv();
  const all = await Promise.all(Array.from({ length: INQUIRY_LIMITS.global + 2 }, (_, i) =>
    submit(env, { phone: '900002' + String(i).padStart(4, '0') }, '192.0.2.' + (i + 1))
  ));
  assert.equal(all.filter((x) => x.status === 201).length, INQUIRY_LIMITS.global);
  assert.equal(all.filter((x) => x.status === 429).length, 2);
  assert.equal(count(env, 'inquiries'), INQUIRY_LIMITS.global);
  env.sql.close();
});

test('expired guard rows do not block new requests; cleanup preserves original enquiry records', async () => {
  const env = makeEnv();
  const original = await submit(env);
  env.sql.prepare('UPDATE public_inquiry_requests SET created_at=?').run(Date.now() - INQUIRY_LIMITS.windowMs - 5);
  assert.equal((await submit(env)).body.inquiry.number, original.body.inquiry.number);
  assert.equal((await submit(env, { qty: 2 })).status, 201);
  env.sql.prepare('UPDATE public_inquiry_requests SET created_at=?').run(Date.now() - INQUIRY_LIMITS.replayMs - 5);
  const later = await submit(env);
  assert.equal(later.status, 201);
  assert.notEqual(later.body.inquiry.number, original.body.inquiry.number);
  assert.equal(count(env, 'inquiries'), 3);
  assert.equal(count(env, 'public_inquiry_requests'), 1);
  env.sql.close();
});

test('public intake advances only inquiry revision and does not conflict with an unrelated operator save', async () => {
  const env = makeEnv();
  const api = client(env);
  const setup = await api('auth/setup', { name: 'Synthetic Owner', phone: '9000000001', password: crypto.randomUUID(), setupKey: env.SETUP_TOKEN });
  assert.equal(setup.status, 201);
  const before = await api('factory/state');
  const publicResponse = await worker.fetch(request(), env);
  assert.equal(publicResponse.status, 201);
  const replayResponse = await worker.fetch(request(), env);
  assert.equal(replayResponse.status, 200);
  assert.deepEqual(await publicResponse.json(), await replayResponse.json());

  const version = await api('factory/version');
  assert.equal(version.version, before.version);
  assert.equal(version.inquiryRevision, before.inquiryRevision + 1);
  const save = await api('factory/state', { expectedVersion: before.version, inquiryRevision: before.inquiryRevision, compact: true,
    command: { name: 'addExpense', args: [{ title: 'Fixture expense', amount: 31 }], id: crypto.randomUUID() } }, 'PUT');
  assert.equal(save.status, 200, JSON.stringify(save));
  assert.equal(save.reload, true);
  const after = await api('factory/state');
  assert.equal(after.inquiryRevision, version.inquiryRevision);
  assert.equal(after.version, before.version + 1);
  assert.equal(after.state.inquiries.length, 1);
  assert.equal(after.state.expenses.length, 1);
  env.sql.close();
});

test('public enquiries arriving after write/restore snapshots survive independent intake', async () => {
  const env = makeEnv(); const api = client(env);
  assert.equal((await api('auth/setup', { name: 'Synthetic Owner', phone: '9000000001', password: crypto.randomUUID(), setupKey: env.SETUP_TOKEN })).status, 201);
  const savedBackup = await api('backups', {}); assert.equal(savedBackup.status, 201);
  const start = await api('factory/state'); const originalBatch = env.DB.batch; let received;
  const inject = (qty) => { env.DB.batch = async (statements) => { env.DB.batch = originalBatch; received = await submit(env, { qty }); return originalBatch(statements); }; };
  inject(31);
  const saved = await api('factory/state', { expectedVersion: start.version, inquiryRevision:start.inquiryRevision, compact:true, command:{ name:'addExpense', args:[{title:'Fixture expense', amount:47}],id:crypto.randomUUID()} }, 'PUT');
  assert.equal(received.status, 201); assert.equal(saved.status, 200);
  const firstRef = received.body.inquiry.number; assert.equal((await api('factory/state')).state.inquiries[0].number, firstRef);
  const beforeRestore = await api('factory/state'); inject(42);
  const restored = await api('backups/restore', {expectedVersion: beforeRestore.version, backupId: savedBackup.id});
  assert.equal(restored.status, 200, JSON.stringify(restored)); assert.equal(received.status, 201);
  const final = await api('factory/state'); assert.equal(final.state.expenses.length, 0); assert.equal(final.inquiryRevision, 2);
  const refs = new Set([firstRef, received.body.inquiry.number]);
  assert.deepEqual(new Set(final.state.inquiries.map(row=>row.number)), refs);
  assert.deepEqual(new Set(restored.state.inquiries.map(row=>row.number)), refs); env.sql.close();
});
