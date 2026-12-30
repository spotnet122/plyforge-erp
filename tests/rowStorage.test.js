import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_CHUNK_CHARS,
  compareAndSaveFactoryRows,
  diffRecordMaps,
  flattenFactoryState,
  loadBackupState,
  loadFactorySnapshot,
  reassembleFactoryState,
  saveChunkedBackup,
  splitIntoUtf8SafeChunks,
} from '../worker/factorySnapshot.js';
import { encodeState } from '../worker/registerPages.js';
import { saveCommand } from '../worker/transactions.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { makeEnv, client } from './localD1.js';

const owner = { name: 'Owner', phone: '9876543210', email: 'owner@example.com', password: 'StrongPassword#1', setupKey: 'local-fixture-key' };

test('flatten/reassemble preserves order, maps, and dynamic singleton/array keys', () => {
  const base = createEmptyFactoryData();
  base.bills = [{ id: 'b2', billNumber: 'B-2' }, { id: 'b1', billNumber: 'B-1' }];
  base.employees = [{ id: 'e1', name: 'A' }, { id: 'e2', name: 'B' }];
  base.bomRecipes = { r1: { qty: 10 } };
  base.attendance = { '2026-12-01': { e1: 'P' } };
  base.cashPlan = { openingBalance: 5000, reserve: 1000 };
  base.challans = [{ id: 'ch1', number: 'CH-1' }];

  const flat = flattenFactoryState(base);
  const rows = [];
  for (const [collection, colMap] of flat) {
    for (const [record_id, entry] of colMap) {
      rows.push({ collection, record_id, sort_index: entry.sortIndex, data_json: entry.dataJson });
    }
  }
  rows.sort((a, b) => (a.collection === b.collection ? a.sort_index - b.sort_index : a.collection.localeCompare(b.collection)));
  const { data } = reassembleFactoryState(rows);
  assert.deepEqual(data.bills, base.bills);
  assert.deepEqual(data.employees, base.employees);
  assert.deepEqual(data.bomRecipes, base.bomRecipes);
  assert.deepEqual(data.attendance, base.attendance);
  assert.deepEqual(data.cashPlan, base.cashPlan);
  assert.deepEqual(data.challans, base.challans);
});

test('stable sort indices write only touched rows on prepend + append', () => {
  const prev = createEmptyFactoryData();
  prev.bills = Array.from({ length: 50 }, (_, i) => ({ id: `b-${i}`, amount: i }));
  prev.employees = Array.from({ length: 20 }, (_, i) => ({ id: `e-${i}`, name: `Emp ${i}` }));
  const prevMap = flattenFactoryState(prev);

  const next = structuredClone(prev);
  next.bills.unshift({ id: 'b-new', amount: 999 });
  next.employees.push({ id: 'e-new', name: 'New Emp' });
  const nextMap = flattenFactoryState(next, prevMap);
  const { upserts, deletes } = diffRecordMaps(prevMap, nextMap);

  assert.equal(deletes.length, 0);
  assert.equal(upserts.length, 2);
  assert.deepEqual(upserts.map((u) => u.recordId).sort(), ['b-new', 'e-new']);
});

test('legacy _pfPages and plain JSON migrate cleanly to factory_records with chunked checkpoint and CAS guard', async () => {
  const env = makeEnv();
  const legacyState = createEmptyFactoryData();
  legacyState.bills = Array.from({ length: 1900 }, (_, i) => ({
    id: `L-${i}`,
    billNumber: `LEG-${i}`,
    date: '2026-12-01',
    status: 'PAID',
    note: 'x'.repeat(600),
  }));
  const encoded = await encodeState(legacyState);
  assert.ok(encoded.pages.length > 0, 'expected _pfPages snapshot');

  const now = new Date().toISOString();
  env.sql.prepare('INSERT INTO factory_state (id, data_json, version, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'main', encoded.json, 4, 'system', now
  );
  for (const page of encoded.pages) {
    env.sql.prepare('INSERT INTO factory_state (id, data_json, version, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)').run(
      page.id, page.json, 4, 'system', now
    );
  }

  const snap = await loadFactorySnapshot(env.DB);
  assert.equal(snap.isLegacy, true);
  assert.equal(snap.data.bills.length, 1900);

  const updated = structuredClone(snap.data);
  updated.expenses.push({ id: 'exp-1', title: 'Diesel', amount: 500 });
  const user = { id: 'u1', name: 'Owner', role: 'OWNER' };
  const ok = await saveCommand(env.DB, snap, updated, user, { id: crypto.randomUUID(), name: 'addExpense', args: [{ title: 'Diesel' }] });
  assert.equal(ok, true);

  // Stale concurrent save with old version touches zero rows.
  const stale = await compareAndSaveFactoryRows(env.DB, {
    prevSnapshot: snap,
    nextState: createEmptyFactoryData(),
    expectedVersion: 4,
    actorId: 'u2',
    timestamp: now,
  });
  assert.equal(stale.ok, false);

  const migrated = await loadFactorySnapshot(env.DB);
  assert.equal(migrated.isLegacy, false);
  assert.equal(migrated.version, 5);
  assert.equal(migrated.data.bills.length, 1900);
  assert.equal(migrated.data.expenses.length, 1);

  const remainingPages = env.sql.prepare("SELECT COUNT(*) AS n FROM factory_state WHERE id LIKE 'page:%'").get().n;
  assert.equal(remainingPages, 0);
  const checkpoint = env.sql.prepare("SELECT reason FROM factory_backups WHERE reason = 'Pre-Row-Upgrade Checkpoint'").get();
  assert.ok(checkpoint);
});

test('> 2 MB dataset with ₹ and surrogate-pair boundaries round-trips via chunked backups and /api/backups metadata', async () => {
  const highSurrogatePrefix = 'A'.repeat(BACKUP_CHUNK_CHARS - 1) + '🪵' + 'B'.repeat(10);
  const parts = splitIntoUtf8SafeChunks(highSurrogatePrefix, BACKUP_CHUNK_CHARS);
  assert.equal(parts.length, 2);
  assert.equal(parts.join(''), highSurrogatePrefix);
  assert.ok(!parts[0].endsWith('\ud83e'), 'must not split UTF-16 surrogate pair');

  const env = makeEnv();
  const a = client(env);
  await a('auth/setup', owner);
  const state = (await a('factory/state')).state;
  state.bills = Array.from({ length: 2600 }, (_, i) => ({
    id: `big-${i}`,
    billNumber: `BIG-${i}`,
    date: '2026-12-01',
    status: 'PAID',
    note: '₹'.repeat(300) + '🪵' + 'z'.repeat(200),
  }));
  const bytes = new TextEncoder().encode(JSON.stringify(state)).byteLength;
  assert.ok(bytes > 2_000_000, `expected > 2 MB payload, got ${bytes}`);

  const saved = await saveChunkedBackup(env.DB, {
    id: 'bk-big',
    version: 1,
    createdBy: 'Owner',
    reason: 'Manual Cloud Backup',
    stateData: state,
    createdAt: new Date().toISOString(),
    prune: true,
  });
  assert.ok(saved.chunks >= 1);
  assert.equal(saved.encoding, 'gzip-base64');
  assert.ok(saved.storedBytes < bytes / 2);
  assert.equal(saved.sizeBytes, bytes);

  const list = await a('backups');
  assert.equal(list.status, 200);
  const entry = list.backups.find((b) => b.id === 'bk-big');
  assert.ok(entry);
  assert.equal(entry.size_bytes, bytes);
  assert.equal(entry.chunks, saved.chunks);

  const restored = await loadBackupState(env.DB, env.sql.prepare('SELECT * FROM factory_backups WHERE id = ?').get('bk-big'));
  assert.equal(restored.bills.length, 2600);
  assert.equal(restored.bills[2599].note, state.bills[2599].note);
});
