import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { decodeState } from './registerPages.js';
import { encodeBackupPayload, decodeBackupPayload, assertBackupMeta, MAX_BACKUP_DECODE_BYTES } from './backupCodec.js';

export const ROW_STORAGE_MARKER = 'rows';
export const CHUNK_BACKUP_MARKER = 'chunks';
export const BACKUP_CHUNK_CHARS = 250000; // Worst-case 4-byte UTF-8 = 1.0 MB, safely under D1's 2 MB row limit.
export const MAX_CLOUD_BACKUPS = 20;
export const MAX_RECORD_BYTES = 1900000; // Stay safely under D1's 2 MB per-row limit.

const MAP_COLLECTIONS = new Set(['bomRecipes', 'attendance']);
const SINGLETON_COLLECTIONS = new Set(['settings']);
const SINGLETON_KEY = '__singleton__';
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function assertSafeKey(key) {
  if (FORBIDDEN_KEYS.has(String(key))) throw new Error('Invalid reserved key.');
}

const encoder = new TextEncoder();

function assertRecordSize(collection, recordId, dataJson) {
  if (encoder.encode(dataJson).byteLength > MAX_RECORD_BYTES) {
    const err = new Error(`Record ${collection}/${recordId} exceeds the database row limit.`);
    err.status = 413;
    throw err;
  }
}

export async function compareAndSaveFactorySnapshot(db, { dataJson, expectedVersion, actorId, timestamp }) {
  const result = await db
    .prepare('UPDATE factory_state SET data_json = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?')
    .bind(dataJson, expectedVersion + 1, actorId, timestamp, 'main', expectedVersion)
    .run();
  return Number(result?.meta?.changes) === 1;
}

export function isRowStorageMarker(rawJson) {
  if (!rawJson || typeof rawJson !== 'string' || !rawJson.startsWith('{"__storage":"rows"')) return false;
  try {
    const parsed = JSON.parse(rawJson);
    return parsed?.__storage === ROW_STORAGE_MARKER;
  } catch {
    return false;
  }
}

export function makeRowStorageMarker(writeToken, validated = false) {
  return JSON.stringify({ __storage: ROW_STORAGE_MARKER, writeToken, ...(validated ? { targetedV: 1 } : {}) });
}

export function parseBackupMeta(row) {
  const raw = row?.meta_json ?? row?.data_json ?? '';
  if (raw.includes('"__storage"')) {
    try {
      const marker = JSON.parse(raw);
      if (marker?.__storage === CHUNK_BACKUP_MARKER) {
        return {
          isChunked: true,
          chunks: Number(marker.chunks || 0),
          sizeBytes: Number(marker.sizeBytes || 0),
          formatVersion: marker.formatVersion,
          encoding: marker.encoding,
          storedBytes: marker.storedBytes,
          compressedBytes: marker.compressedBytes,
          sha256: marker.sha256,
        };
      }
    } catch {
      // Fall through to legacy plain-JSON handling.
    }
  }
  return {
    isChunked: false,
    chunks: 0,
    sizeBytes: Number.isFinite(Number(row?.raw_len)) ? Number(row.raw_len) : encoder.encode(raw).byteLength,
  };
}

export function splitIntoUtf8SafeChunks(str, maxChars = BACKUP_CHUNK_CHARS) {
  if (!str) return [''];
  const chunks = [];
  let offset = 0;
  while (offset < str.length) {
    let end = Math.min(offset + maxChars, str.length);
    if (end < str.length) {
      const lastCode = str.charCodeAt(end - 1);
      // Never split a UTF-16 surrogate pair across two D1 TEXT rows.
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) end -= 1;
    }
    chunks.push(str.slice(offset, end));
    offset = end;
  }
  return chunks;
}

function recordKeyFor(item, index, usedIds) {
  let base;
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    if (typeof item.id === 'string' && item.id.trim()) base = item.id.trim();
    else if (typeof item.id === 'number' && Number.isFinite(item.id)) base = String(item.id);
    else base = `__idx_${index}`;
  } else {
    base = `__idx_${index}`;
  }
  if (base === SINGLETON_KEY || base.startsWith('__id::')) base = `__id::${base}`;
  let candidate = base;
  let dup = 2;
  while (usedIds.has(candidate)) {
    candidate = `${base}#${dup}`;
    dup += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

/**
 * Assigns stable REAL sort indices so prepending (e.g. bills/POs/jobs), appending
 * (e.g. employees), editing, or deleting a record writes only the touched row(s).
 */
function assignStableSortIndices(recordIds, prevSortById) {
  const n = recordIds.length;
  const result = new Array(n);
  if (!prevSortById || prevSortById.size === 0) {
    for (let i = 0; i < n; i++) result[i] = i;
    return result;
  }

  let prevExistingSort = -Infinity;
  let canKeepExisting = true;
  for (let i = 0; i < n; i++) {
    const prev = prevSortById.get(recordIds[i]);
    if (prev !== undefined) {
      if (!(prev > prevExistingSort)) {
        canKeepExisting = false;
        break;
      }
      prevExistingSort = prev;
      result[i] = prev;
    }
  }
  if (!canKeepExisting) {
    for (let i = 0; i < n; i++) result[i] = i;
    return result;
  }

  let i = 0;
  while (i < n) {
    if (result[i] !== undefined) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < n && result[i] === undefined) i += 1;
    const end = i;
    const count = end - start;
    const left = start > 0 ? result[start - 1] : undefined;
    const right = end < n ? result[end] : undefined;

    if (left === undefined && right === undefined) {
      for (let j = 0; j < count; j++) result[start + j] = j;
    } else if (left === undefined) {
      for (let j = 0; j < count; j++) result[start + j] = right - (count - j);
    } else if (right === undefined) {
      for (let j = 0; j < count; j++) result[start + j] = left + 1 + j;
    } else {
      const step = (right - left) / (count + 1);
      if (step === 0 || !Number.isFinite(step) || left + step <= left || left + count * step >= right) {
        for (let k = 0; k < n; k++) result[k] = k;
        return result;
      }
      for (let j = 0; j < count; j++) result[start + j] = left + (j + 1) * step;
    }
  }
  return result;
}

export function flattenFactoryState(state, prevSortMap = null) {
  const base = createEmptyFactoryData();
  const merged = { ...base, ...(state || {}) };
  const rows = new Map();

  for (const [collection, value] of Object.entries(merged)) {
    assertSafeKey(collection);
    const colMap = new Map();
    if (SINGLETON_COLLECTIONS.has(collection)) {
      const mergedSettings = { ...base.settings, ...(value && typeof value === 'object' && !Array.isArray(value) ? value : {}) };
      const dataJson = JSON.stringify(mergedSettings);
      assertRecordSize(collection, 'main', dataJson);
      colMap.set('main', { sortIndex: 0, dataJson });
    } else if (MAP_COLLECTIONS.has(collection)) {
      const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      for (const [k, v] of Object.entries(obj)) {
        if (v === undefined) continue;
        assertSafeKey(k);
        const dataJson = JSON.stringify(v);
        assertRecordSize(collection, k, dataJson);
        colMap.set(String(k), { sortIndex: 0, dataJson });
      }
    } else if (Array.isArray(value)) {
      const usedIds = new Set();
      const ids = value.map((item, idx) => recordKeyFor(item, idx, usedIds));
      const prevCol = prevSortMap?.get(collection);
      const prevSortById = new Map();
      if (prevCol) {
        for (const [rid, entry] of prevCol) prevSortById.set(rid, entry.sortIndex);
      }
      const indices = assignStableSortIndices(ids, prevSortById);
      for (let i = 0; i < value.length; i++) {
        const dataJson = JSON.stringify(value[i]);
        assertRecordSize(collection, ids[i], dataJson);
        colMap.set(ids[i], { sortIndex: indices[i], dataJson });
      }
    } else if (value !== undefined) {
      const dataJson = JSON.stringify(value);
      assertRecordSize(collection, SINGLETON_KEY, dataJson);
      colMap.set(SINGLETON_KEY, { sortIndex: 0, dataJson });
    }
    rows.set(collection, colMap);
  }
  return rows;
}

export function reassembleFactoryState(recordRows) {
  const data = createEmptyFactoryData();
  const sortMap = new Map();

  for (const row of recordRows || []) {
    const collection = row.collection;
    if (FORBIDDEN_KEYS.has(String(collection))) continue;
    const recordId = String(row.record_id);
    if (FORBIDDEN_KEYS.has(recordId)) continue;
    const sortIndex = Number(row.sort_index || 0);
    const parsed = JSON.parse(row.data_json);

    let colSort = sortMap.get(collection);
    if (!colSort) {
      colSort = new Map();
      sortMap.set(collection, colSort);
    }
    colSort.set(recordId, { sortIndex, dataJson: row.data_json });

    if (SINGLETON_COLLECTIONS.has(collection)) {
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data[collection] = { ...data[collection], ...parsed };
      }
    } else if (MAP_COLLECTIONS.has(collection)) {
      if (!data[collection] || typeof data[collection] !== 'object' || Array.isArray(data[collection])) {
        data[collection] = {};
      }
      data[collection][recordId] = parsed;
    } else if (recordId === SINGLETON_KEY && !Array.isArray(data[collection])) {
      data[collection] = parsed;
    } else if (Array.isArray(data[collection])) {
      data[collection].push(parsed);
    } else if (Object.hasOwn(data, collection)) {
      data[collection] = parsed;
    } else {
      data[collection] = [parsed];
    }
  }
  return { data, sortMap };
}

export function diffRecordMaps(prevMap, nextMap, { forceWriteAll = false } = {}) {
  const upserts = [];
  const deletes = [];

  for (const [collection, nextCol] of nextMap) {
    const prevCol = forceWriteAll ? null : prevMap?.get(collection);
    for (const [recordId, entry] of nextCol) {
      const prevEntry = prevCol?.get(recordId);
      if (!prevEntry || prevEntry.dataJson !== entry.dataJson || prevEntry.sortIndex !== entry.sortIndex) {
        upserts.push({ collection, recordId, sortIndex: entry.sortIndex, dataJson: entry.dataJson });
      }
    }
    if (prevCol) {
      for (const recordId of prevCol.keys()) {
        if (!nextCol.has(recordId)) deletes.push({ collection, recordId });
      }
    }
  }

  if (!forceWriteAll && prevMap) {
    for (const [collection, prevCol] of prevMap) {
      if (!nextMap.has(collection)) {
        for (const recordId of prevCol.keys()) deletes.push({ collection, recordId });
      }
    }
  }

  return { upserts, deletes };
}

/**
 * Loads the current factory snapshot from D1.
 * Transparently reads:
 * - normalized `factory_records` rows (when marked `__storage: "rows"`),
 * - legacy single-row JSON, and
 * - legacy `_pfPages` page-based snapshots.
 */
export async function loadFactorySnapshot(db, { collections = null } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await readSnapshot(db, collections);
    const verify = await db.prepare('SELECT version FROM factory_state WHERE id=?').bind('main').first();
    if (verify && Number(verify.version) === snapshot.version) return snapshot;
  }
  throw Error('Factory changed during read. Please retry.');
}
/**
 * Read all normalized records against a caller's already-observed root.
 * The authoritative caller MUST recheck the exact root/version after reading
 * records and public intake. This avoids querying that root twice.
 */
export function readNormalizedSnapshotAtHead(db, head) {
  if (!head?.exists || !isRowStorageMarker(head.marker)) throw Error('Expected normalized factory head.');
  return readSnapshot(db, null, { id: 'main', data_json: head.marker, version: head.version, updated_at: head.updatedAt });
}
async function readSnapshot(db, collections, knownRow = null) {
  const row = knownRow || await db.prepare('SELECT id, data_json, version, updated_at FROM factory_state WHERE id = ?').bind('main').first();

  if (!row) {
    const initial = createEmptyFactoryData();
    const now = new Date().toISOString();
    const writeToken = crypto.randomUUID();
    const marker = makeRowStorageMarker(writeToken);
    const flat = flattenFactoryState(initial);
    const statements = [
      db
        .prepare('INSERT OR IGNORE INTO factory_state (id, data_json, version, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind('main', marker, 1, 'system', now),
    ];
    for (const [collection, colMap] of flat) {
      for (const [recordId, entry] of colMap) {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO factory_records (collection, record_id, sort_index, data_json, updated_at)
               SELECT ?, ?, ?, ?, ?
               WHERE EXISTS (SELECT 1 FROM factory_state WHERE id = 'main' AND version = 1 AND data_json = ?)`
            )
            .bind(collection, recordId, entry.sortIndex, entry.dataJson, now, marker)
        );
      }
    }
    const [inserted] = await db.batch(statements);
    if (!Number(inserted?.meta?.changes)) {
      return readSnapshot(db, collections);
    }
    return { raw: marker, data: initial, version: 1, updatedAt: now, isLegacy: false, recordMap: flat };
  }

  if (!isRowStorageMarker(row.data_json)) {
    const decoded = await decodeState(db, row.data_json);
    const parsed = { ...createEmptyFactoryData(), ...decoded };
    return {
      raw: row.data_json,
      data: parsed,
      version: Number(row.version),
      updatedAt: row.updated_at,
      isLegacy: true,
      recordMap: null,
    };
  }

  let results;
  if (Array.isArray(collections) && collections.length > 0) {
    const placeholders = collections.map(() => '?').join(', ');
    ({ results } = await db
      .prepare(
        `SELECT collection, record_id, sort_index, data_json FROM factory_records WHERE collection IN (${placeholders}) ORDER BY collection ASC, sort_index ASC, record_id ASC`
      )
      .bind(...collections)
      .all());
  } else {
    ({ results } = await db
      .prepare('SELECT collection, record_id, sort_index, data_json FROM factory_records ORDER BY collection ASC, sort_index ASC, record_id ASC')
      .all());
  }
  const { data, sortMap } = reassembleFactoryState(results || []);
  return {
    raw: row.data_json,
    data,
    version: Number(row.version),
    updatedAt: row.updated_at,
    isLegacy: false,
    recordMap: sortMap,
  };
}

/**
 * Builds guarded row-level diff statements to execute inside a single D1 transaction
 * after `UPDATE factory_state SET data_json = marker, version = nextVersion ...`.
 */
export function buildRowDiffStatements(db, { prevSnapshot, nextState, nextVersion, marker, timestamp, replaceAll = false }) {
  const nextMap = flattenFactoryState(nextState, prevSnapshot?.isLegacy ? null : prevSnapshot?.recordMap);
  const fullReplace = Boolean(prevSnapshot?.isLegacy || replaceAll);
  const { upserts, deletes } = diffRecordMaps(prevSnapshot?.recordMap, nextMap, { forceWriteAll: fullReplace });
  const guard = "EXISTS (SELECT 1 FROM factory_state WHERE id = 'main' AND version = ? AND data_json = ?)";
  const statements = [];

  if (fullReplace) {
    statements.push(db.prepare(`DELETE FROM factory_records WHERE ${guard}`).bind(nextVersion, marker));
  } else {
    for (const del of deletes) {
      statements.push(
        db
          .prepare(`DELETE FROM factory_records WHERE collection = ? AND record_id = ? AND ${guard}`)
          .bind(del.collection, del.recordId, nextVersion, marker)
      );
    }
  }

  for (const row of upserts) {
    statements.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO factory_records (collection, record_id, sort_index, data_json, updated_at)
           SELECT ?, ?, ?, ?, ?
           WHERE ${guard}`
        )
        .bind(row.collection, row.recordId, row.sortIndex, row.dataJson, timestamp, nextVersion, marker)
    );
  }

  return { statements, writes: upserts.length + deletes.length };
}

export async function compareAndSaveFactoryRows(
  db,
  { prevSnapshot, nextState, expectedVersion, actorId, timestamp, replaceAll = false }
) {
  const nextVersion = expectedVersion + 1;
  const marker = makeRowStorageMarker(crypto.randomUUID());
  const { statements: diffStmts, writes } = buildRowDiffStatements(db, {
    prevSnapshot,
    nextState,
    nextVersion,
    marker,
    timestamp,
    replaceAll,
  });

  const statements = [
    db
      .prepare('UPDATE factory_state SET data_json = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?')
      .bind(marker, nextVersion, actorId, timestamp, 'main', expectedVersion),
    ...diffStmts,
  ];
  const results = await db.batch(statements);
  const won = Number(results?.[0]?.meta?.changes) === 1;
  return { ok: won, version: nextVersion, writes };
}

export async function buildChunkedBackupStatements(
  db,
  {
    id,
    version,
    createdBy,
    reason,
    stateData,
    createdAt,
    guardVersion = null,
    guardMarker = null,
    pruneAutoOnly = false,
    pruneAll = false,
  }
) {
  const { payload, ...meta } = await encodeBackupPayload(JSON.stringify(stateData));
  const chunks = splitIntoUtf8SafeChunks(payload, BACKUP_CHUNK_CHARS);
  const marker = JSON.stringify({ __storage: CHUNK_BACKUP_MARKER, chunks: chunks.length, ...meta });

  const hasGuard = guardVersion !== null && guardMarker !== null;
  const guardSql = hasGuard ? "EXISTS (SELECT 1 FROM factory_state WHERE id = 'main' AND version = ? AND data_json = ?)" : '';
  const guardArgs = hasGuard ? [guardVersion, guardMarker] : [];

  const statements = [
    hasGuard
      ? db
          .prepare(
            `INSERT INTO factory_backups (id, version, created_by, reason, data_json, created_at)
             SELECT ?, ?, ?, ?, ?, ? WHERE ${guardSql}`
          )
          .bind(id, version, createdBy, reason, marker, createdAt, ...guardArgs)
      : db
          .prepare(
            'INSERT INTO factory_backups (id, version, created_by, reason, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .bind(id, version, createdBy, reason, marker, createdAt),
  ];

  for (let i = 0; i < chunks.length; i++) {
    statements.push(
      hasGuard
        ? db
            .prepare(
              `INSERT INTO factory_backup_chunks (backup_id, chunk_index, chunk_data)
               SELECT ?, ?, ? WHERE ${guardSql}`
            )
            .bind(id, i, chunks[i], ...guardArgs)
        : db
            .prepare('INSERT INTO factory_backup_chunks (backup_id, chunk_index, chunk_data) VALUES (?, ?, ?)')
            .bind(id, i, chunks[i])
    );
  }

  if (pruneAutoOnly) {
    const keep = `SELECT id FROM factory_backups WHERE reason IN ('Auto checkpoint','Auto Checkpoint') ORDER BY created_at DESC, version DESC, id DESC LIMIT ?`;
    const whereGuard = hasGuard ? ` AND ${guardSql}` : '';
    statements.push(
      db
        .prepare(
          `DELETE FROM factory_backup_chunks
           WHERE backup_id IN (SELECT id FROM factory_backups WHERE reason IN ('Auto checkpoint','Auto Checkpoint') AND id NOT IN (${keep}))${whereGuard}`
        )
        .bind(MAX_CLOUD_BACKUPS, ...guardArgs)
    );
    statements.push(
      db
        .prepare(
          `DELETE FROM factory_backups
           WHERE reason IN ('Auto checkpoint','Auto Checkpoint') AND id NOT IN (${keep})${whereGuard}`
        )
        .bind(MAX_CLOUD_BACKUPS, ...guardArgs)
    );
  } else if (pruneAll) {
    const keep = 'SELECT id FROM factory_backups ORDER BY created_at DESC, version DESC, id DESC LIMIT ?';
    const whereGuard = hasGuard ? ` AND ${guardSql}` : '';
    statements.push(
      db
        .prepare(`DELETE FROM factory_backup_chunks WHERE backup_id NOT IN (${keep})${whereGuard}`)
        .bind(MAX_CLOUD_BACKUPS, ...guardArgs)
    );
    statements.push(
      db.prepare(`DELETE FROM factory_backups WHERE id NOT IN (${keep})${whereGuard}`).bind(MAX_CLOUD_BACKUPS, ...guardArgs)
    );
  }

  return { statements, ...meta, chunks: chunks.length };
}

export async function saveChunkedBackup(db, { id, version, createdBy, reason, stateData, createdAt, prune = false }) {
  const { statements, ...meta } = await buildChunkedBackupStatements(db, {
    id,
    version,
    createdBy,
    reason,
    stateData,
    createdAt,
    pruneAutoOnly: false,
    pruneAll: prune,
  });
  await db.batch(statements);
  return { id, version, ...meta };
}

export async function loadBackupState(db, backupRow) {
  const meta = parseBackupMeta(backupRow);
  if (!meta.isChunked) {
    const decoded = await decodeState(db, backupRow.data_json);
    return { ...createEmptyFactoryData(), ...decoded };
  }
  // Validate marker version and byte sizes before reading actual chunks. D1 TEXT
  // length is characters, so count bytes explicitly using the BLOB representation.
  const versioned = meta.formatVersion !== undefined || meta.encoding !== undefined || meta.sha256 !== undefined || meta.storedBytes !== undefined || meta.compressedBytes !== undefined;
  if (versioned) assertBackupMeta(meta);
  const expectedStored = versioned ? meta.storedBytes : meta.sizeBytes;
  if (!Number.isSafeInteger(meta.chunks) || meta.chunks < 1 || !Number.isSafeInteger(expectedStored) ||
      expectedStored <= 0 || (versioned && expectedStored > MAX_BACKUP_DECODE_BYTES) ||
      meta.chunks > Math.ceil(expectedStored / BACKUP_CHUNK_CHARS) + 1) throw Error('Invalid backup size or chunk metadata.');
  const stats = await db.prepare(
    'SELECT COUNT(*) AS chunks, COALESCE(SUM(LENGTH(CAST(chunk_data AS BLOB))), 0) AS bytes, COALESCE(MAX(LENGTH(CAST(chunk_data AS BLOB))),0) AS largest FROM factory_backup_chunks WHERE backup_id = ?'
  ).bind(backupRow.id).first();
  if (!stats || Number(stats.chunks) !== meta.chunks || Number(stats.bytes) !== expectedStored ||
      Number(stats.largest) > BACKUP_CHUNK_CHARS * 4) throw Error('Backup chunks are incomplete or missing.');
  const { results } = await db
    .prepare('SELECT chunk_index, chunk_data FROM factory_backup_chunks WHERE backup_id = ? ORDER BY chunk_index ASC')
    .bind(backupRow.id)
    .all();
  if (!results || results.length !== meta.chunks ||
      results.some((row, i) => Number(row.chunk_index) !== i || typeof row.chunk_data !== 'string')) {
    throw new Error('Backup chunks are incomplete or missing.');
  }
  const chunks = results.map(r => r.chunk_data);
  const combined = versioned ? await decodeBackupPayload(meta, chunks) : chunks.join('');
  return { ...createEmptyFactoryData(), ...JSON.parse(combined) };
}
