import assert from 'node:assert/strict';
import test from 'node:test';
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
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';

/** Minimal in-memory SQLite-like mock matching D1's prepare/bind/batch/first/all/run API. */
function createMockD1() {
  const factoryState = new Map();
  const factoryRecords = new Map(); // `${col}\0${rid}` -> row
  const factoryBackups = new Map();
  const backupChunks = new Map(); // `${bid}\0${idx}` -> row

  const execStmt = (sql, args) => {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (norm.startsWith('SELECT id, data_json, version, updated_at FROM factory_state')) {
      return { first: async () => factoryState.get(args[0]) || null };
    }
    if (norm.startsWith('INSERT INTO factory_state')) {
      return {
        run: async () => {
          factoryState.set(args[0], { id: args[0], data_json: args[1], version: args[2], updated_by: args[3], updated_at: args[4] });
          return { meta: { changes: 1 } };
        },
      };
    }
    if (norm.startsWith('UPDATE factory_state SET data_json = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?')) {
      return {
        run: async () => {
          const row = factoryState.get(args[4]);
          if (!row || row.version !== args[5]) return { meta: { changes: 0 } };
          factoryState.set(args[4], { ...row, data_json: args[0], version: args[1], updated_by: args[2], updated_at: args[3] });
          return { meta: { changes: 1 } };
        },
      };
    }
    if (norm.startsWith('SELECT collection, record_id, sort_index, data_json FROM factory_records')) {
      return {
        all: async () => {
          const hasFilter = norm.includes('WHERE collection IN');
          const allowed = hasFilter ? new Set(args) : null;
          const rows = [...factoryRecords.values()]
            .filter((r) => !allowed || allowed.has(r.collection))
            .sort((a, b) => a.collection.localeCompare(b.collection) || a.sort_index - b.sort_index);
          return { results: rows };
        },
      };
    }
    if (norm.startsWith('DELETE FROM factory_records WHERE EXISTS')) {
      return {
        run: async () => {
          const st = factoryState.get('main');
          if (!st || st.version !== args[0] || st.data_json !== args[1]) return { meta: { changes: 0 } };
          const count = factoryRecords.size;
          factoryRecords.clear();
          return { meta: { changes: count } };
        },
      };
    }
    if (norm.startsWith('DELETE FROM factory_records WHERE collection = ? AND record_id = ?')) {
      return {
        run: async () => {
          const st = factoryState.get('main');
          if (!st || st.version !== args[2] || st.data_json !== args[3]) return { meta: { changes: 0 } };
          const existed = factoryRecords.delete(`${args[0]}\0${args[1]}`);
          return { meta: { changes: existed ? 1 : 0 } };
        },
      };
    }
    if (norm.startsWith('INSERT OR REPLACE INTO factory_records')) {
      const guarded = norm.includes('WHERE EXISTS');
      return {
        run: async () => {
          if (guarded) {
            const st = factoryState.get('main');
            if (!st || st.version !== args[5] || st.data_json !== args[6]) return { meta: { changes: 0 } };
          }
          factoryRecords.set(`${args[0]}\0${args[1]}`, {
            collection: args[0], record_id: args[1], sort_index: args[2], data_json: args[3], updated_at: args[4],
          });
          return { meta: { changes: 1 } };
        },
      };
    }
    if (norm.startsWith('INSERT INTO factory_backups')) {
      return {
        run: async () => {
          factoryBackups.set(args[0], {
            id: args[0], version: args[1], created_by: args[2], reason: args[3], data_json: args[4], created_at: args[5],
          });
          return { meta: { changes: 1 } };
        },
      };
    }
    if (norm.startsWith('INSERT INTO factory_backup_chunks')) {
      return {
        run: async () => {
          backupChunks.set(`${args[0]}\0${args[1]}`, { backup_id: args[0], chunk_index: args[1], chunk_data: args[2] });
          return { meta: { changes: 1 } };
        },
      };
    }
    if (norm.startsWith('DELETE FROM factory_backup_chunks WHERE backup_id NOT IN')) {
      return {
        run: async () => {
          const keep = new Set(
            [...factoryBackups.values()]
              .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.version - a.version || b.id.localeCompare(a.id))
              .slice(0, args[0])
              .map((b) => b.id)
          );
          let changes = 0;
          for (const [k, row] of backupChunks) {
            if (!keep.has(row.backup_id)) { backupChunks.delete(k); changes += 1; }
          }
          return { meta: { changes } };
        },
      };
    }
    if (norm.startsWith('DELETE FROM factory_backups WHERE id NOT IN')) {
      return {
        run: async () => {
          const keep = new Set(
            [...factoryBackups.values()]
              .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.version - a.version || b.id.localeCompare(a.id))
              .slice(0, args[0])
              .map((b) => b.id)
          );
          let changes = 0;
          for (const [id] of factoryBackups) {
            if (!keep.has(id)) { factoryBackups.delete(id); changes += 1; }
          }
          return { meta: { changes } };
        },
      };
    }
    if (norm.startsWith('SELECT chunk_index, chunk_data FROM factory_backup_chunks')) {
      return {
        all: async () => {
          const results = [...backupChunks.values()]
            .filter((r) => r.backup_id === args[0])
            .sort((a, b) => a.chunk_index - b.chunk_index);
          return { results };
        },
      };
    }
    throw new Error(`Unhandled SQL in mock D1: ${norm}`);
  };

  return {
    factoryState,
    factoryRecords,
    factoryBackups,
    backupChunks,
    prepare(sql) {
      const api = execStmt(sql, []);
      return {
        ...api,
        bind: (...args) => execStmt(sql, args),
      };
    },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    },
  };
}

test('flatten + reassemble preserves full factory state, array order, settings and map keys', () => {
  const flat = flattenFactoryState(SEED_FACTORY_DATA);
  const rows = [];
  for (const [collection, colMap] of flat) {
    for (const [recordId, entry] of colMap) {
      rows.push({ collection, record_id: recordId, sort_index: entry.sortIndex, data_json: entry.dataJson });
    }
  }
  rows.sort((a, b) => a.collection.localeCompare(b.collection) || a.sort_index - b.sort_index);
  const { data } = reassembleFactoryState(rows);
  assert.deepEqual(data.bills, SEED_FACTORY_DATA.bills);
  assert.deepEqual(data.employees, SEED_FACTORY_DATA.employees);
  assert.deepEqual(data.attendance, SEED_FACTORY_DATA.attendance);
  assert.deepEqual(data.bomRecipes, SEED_FACTORY_DATA.bomRecipes);
  assert.deepEqual(data.settings, SEED_FACTORY_DATA.settings);
});

test('stable sort indices mean prepending a bill or appending an employee writes only 1 row', () => {
  const prev = flattenFactoryState(SEED_FACTORY_DATA);
  const nextState = structuredClone(SEED_FACTORY_DATA);
  nextState.bills = [{ id: 'b-new', billNumber: 'GST-999' }, ...nextState.bills];
  nextState.employees = [...nextState.employees, { id: 'emp-new', name: 'New Worker' }];

  const next = flattenFactoryState(nextState, prev);
  const { upserts, deletes } = diffRecordMaps(prev, next);
  assert.equal(deletes.length, 0);
  assert.equal(upserts.length, 2);
  assert.deepEqual(upserts.map((u) => u.recordId).sort(), ['b-new', 'emp-new']);
});

test('legacy single-row snapshot seamlessly migrates to factory_records and blocks stale CAS writes', async () => {
  const db = createMockD1();
  db.factoryState.set('main', {
    id: 'main',
    version: 2,
    updated_by: 'owner',
    updated_at: '2026-12-18T00:00:00.000Z',
    data_json: JSON.stringify(SEED_FACTORY_DATA),
  });

  const legacySnap = await loadFactorySnapshot(db);
  assert.equal(legacySnap.isLegacy, true);
  assert.equal(legacySnap.version, 2);

  // Two concurrent writers start from version 2; only winner migrates & updates factory_records.
  const stateA = structuredClone(legacySnap.data);
  stateA.bills = [{ id: 'bill-winner', billNumber: 'GST-WIN' }, ...stateA.bills];
  const stateB = structuredClone(legacySnap.data);
  stateB.bills = [{ id: 'bill-loser', billNumber: 'GST-LOSE' }, ...stateB.bills];

  const [resA, resB] = await Promise.all([
    compareAndSaveFactoryRows(db, { prevSnapshot: legacySnap, nextState: stateA, expectedVersion: 2, actorId: 'a', timestamp: 't1' }),
    compareAndSaveFactoryRows(db, { prevSnapshot: legacySnap, nextState: stateB, expectedVersion: 2, actorId: 'b', timestamp: 't2' }),
  ]);

  assert.equal(resA.ok, true);
  assert.equal(resB.ok, false);
  assert.equal(resA.version, 3);

  const after = await loadFactorySnapshot(db);
  assert.equal(after.isLegacy, false);
  assert.equal(after.version, 3);
  assert.equal(after.data.bills[0].id, 'bill-winner');
  assert.ok(!after.data.bills.some((b) => b.id === 'bill-loser'));
  assert.ok(db.factoryRecords.size >= 50);

  // Contractor-scoped SQL load reads only allowed collections.
  const contractorSnap = await loadFactorySnapshot(db, { collections: ['settings', 'contractJobs'] });
  assert.equal(contractorSnap.data.bills.length, 0);
  assert.equal(contractorSnap.data.contractJobs.length, SEED_FACTORY_DATA.contractJobs.length);
});

test('multi-megabyte factory (> 2 MB) stores cleanly in row mode and chunked backups round-trip without UTF-16 splits', async () => {
  const db = createMockD1();
  const initial = await loadFactorySnapshot(db);
  const big = createEmptyFactoryData();
  // Create 2,600 bills (~2.8 MB JSON with Unicode ₹ symbol) -> impossible in a single 2 MB D1 row.
  for (let i = 0; i < 2600; i++) {
    big.bills.push({
      id: `b-${i}`,
      billNumber: `GST-${i}`,
      date: '2026-12-22',
      partyName: `Dealer ₹ ${i} — ` + 'Ply'.repeat(280),
      grandTotal: 15000 + i,
    });
  }
  const bigJsonLen = JSON.stringify(big).length;
  assert.ok(bigJsonLen > 2_000_000, `Expected >2 MB payload, got ${bigJsonLen}`);

  const saveRes = await compareAndSaveFactoryRows(db, {
    prevSnapshot: initial,
    nextState: big,
    expectedVersion: initial.version,
    actorId: 'owner',
    timestamp: '2026-12-22T06:00:00Z',
  });
  assert.equal(saveRes.ok, true);
  assert.ok(db.factoryState.get('main').data_json.length < 120);

  const reloaded = await loadFactorySnapshot(db);
  assert.equal(reloaded.data.bills.length, 2600);
  assert.equal(reloaded.data.bills[0].id, 'b-0');
  assert.equal(reloaded.data.bills[2599].id, 'b-2599');

  const backupMeta = await saveChunkedBackup(db, {
    id: 'bk-big',
    version: reloaded.version,
    createdBy: 'Owner',
    reason: 'Big test',
    stateData: big,
    createdAt: '2026-12-22T06:01:00Z',
    prune: true,
  });
  assert.ok(backupMeta.chunks > 8);
  assert.ok(backupMeta.sizeBytes > 2_000_000);
  const restored = await loadBackupState(db, db.factoryBackups.get('bk-big'));
  assert.equal(restored.bills.length, 2600);
  assert.equal(restored.bills[1234].partyName, big.bills[1234].partyName);

  // Surrogate pair safety check across exact chunk boundary.
  const withEmoji = 'a'.repeat(BACKUP_CHUNK_CHARS - 1) + '🪵' + 'z'.repeat(10);
  const parts = splitIntoUtf8SafeChunks(withEmoji, BACKUP_CHUNK_CHARS);
  assert.equal(parts.join(''), withEmoji);
  assert.ok(!/[\uD800-\uDBFF]$/.test(parts[0]));
});
