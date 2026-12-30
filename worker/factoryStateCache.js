import { isRowStorageMarker, loadFactorySnapshot, readNormalizedSnapshotAtHead } from './factorySnapshot.js';

const TTL_MS = 60_000;
const MAX_ESTIMATED_BYTES = 8 * 1024 * 1024;
const TOTAL_ESTIMATED_BYTES = 12 * 1024 * 1024;
const MAX_DATABASES = 2;
// Store only complete normalized snapshots, scoped by the D1 binding object.
// This is a performance hint, never an authorization or concurrency authority.
const snapshots = new Map();

export async function getFactoryHead(db) {
  const row = await db.prepare(`SELECT
      (SELECT version FROM factory_state WHERE id='main') AS version,
      (SELECT CASE WHEN data_json LIKE '{"__storage":"rows"%' THEN data_json ELSE NULL END FROM factory_state WHERE id='main') AS marker,
      (SELECT updated_at FROM factory_state WHERE id='main') AS updated_at,
      (SELECT COALESCE(MAX(rowid),0) FROM inquiries) AS inquiry_revision`).first();
  return {
    exists: row?.version != null,
    version: Number(row?.version || 1),
    marker: row?.marker ?? null,
    updatedAt: row?.updated_at ?? null,
    inquiryRevision: Number(row?.inquiry_revision || 0),
  };
}

const sameBusinessHead = (a, b) => a.exists && b.exists &&
  a.version === b.version && a.marker === b.marker && a.updatedAt === b.updatedAt;
const sameHead = (a, b) => sameBusinessHead(a, b) && a.inquiryRevision === b.inquiryRevision;

// Count the raw data, per-record overhead, and public-only rows. Very large
// factories bypass rather than allowing an unbounded isolate memory cache.
function estimatedSize(snapshot) {
  if (snapshot.isLegacy || !snapshot.recordMap) return Infinity;
  let size = 0;
  for (const records of snapshot.recordMap.values()) {
    for (const [recordId, record] of records) {
      size += recordId.length * 2 + record.dataJson.length * 2 + 128;
      if (size > MAX_ESTIMATED_BYTES) return Infinity;
    }
  }
  for (const inquiry of snapshot.data.inquiries || []) {
    size += JSON.stringify(inquiry).length * 2 + 128;
    if (size > MAX_ESTIMATED_BYTES) return Infinity;
  }
  return size;
}
function pruneExpired() {
  const cutoff = Date.now() - TTL_MS;
  for (const [db, entries] of snapshots) {
    const live = entries.filter(entry => entry.at > cutoff);
    if (!live.length) snapshots.delete(db);
    else snapshots.set(db, live);
  }
}
// Factory snapshots contain only JSON data and a map of immutable scalar row
// metadata. Clone these explicitly instead of deep-cloning duplicated JSON
// strings and thousands of objects on each read.
function copyRecordMap(recordMap) {
  return new Map(Array.from(recordMap, ([collection, records]) =>
    [collection, new Map(Array.from(records, ([id, row]) => [id, { ...row }]))]));
}
function encodeSnapshot(snapshot) {
  const { data, recordMap, ...meta } = snapshot;
  return { meta, dataJson: JSON.stringify(data), recordMap: copyRecordMap(recordMap) };
}
function decodeSnapshot(encoded) {
  return { ...encoded.meta, data: JSON.parse(encoded.dataJson), recordMap: copyRecordMap(encoded.recordMap) };
}
function getCached(db, head) {
  pruneExpired();
  const entries = snapshots.get(db);
  const cached = entries?.find(entry => sameHead(entry.head, head));
  if (!cached) return null;
  snapshots.delete(db);
  snapshots.set(db, entries);
  return decodeSnapshot(cached.snapshot);
}

// Older snapshots are used ONLY for optional authenticated GET deltas.
// Never resolve an ambiguous tuple or bypass the current authoritative read.
export function getPriorFactorySnapshot(db, version, inquiryRevision) {
  pruneExpired();
  const matches = snapshots.get(db)?.filter(entry =>
    entry.head.version === version && entry.head.inquiryRevision === inquiryRevision);
  return matches?.length === 1 ? JSON.parse(matches[0].snapshot.dataJson) : null;
}

function putCached(db, head, snapshot) {
  const size = estimatedSize(snapshot);
  if (!Number.isFinite(size)) return;
  pruneExpired();
  const entries = (snapshots.get(db) || []).filter(entry => !sameHead(entry.head, head));
  entries.push({ head, snapshot: encodeSnapshot(snapshot), at: Date.now(), size });
  snapshots.delete(db);
  snapshots.set(db, entries.slice(-2));
  while (snapshots.size > MAX_DATABASES) snapshots.delete(snapshots.keys().next().value);
  let total = 0;
  for (const entries of snapshots.values()) for (const entry of entries) total += entry.size;
  while (total > TOTAL_ESTIMATED_BYTES) {
    const [oldDb, oldEntries] = snapshots.entries().next().value;
    total -= oldEntries.shift().size;
    if (!oldEntries.length) snapshots.delete(oldDb);
  }
}

function mergeInquiries(stateInquiries, dbInquiries) {
  const byId = new Map();
  for (const row of stateInquiries) byId.set(row.id, row);
  for (const row of dbInquiries) if (!byId.has(row.id)) byId.set(row.id, row);
  return Array.from(byId.values());
}

/** Always checks the authoritative head, including the independent public intake revision. */
export async function loadAuthoritativeFactoryState(db, knownHead = null) {
  let head = knownHead || await getFactoryHead(db);
  for (let attempt = 0; attempt < 3; attempt++) {
    const cached = getCached(db, head);
    if (cached) return cached;
    const snapshot = head.exists && isRowStorageMarker(head.marker)
      ? await readNormalizedSnapshotAtHead(db, head)
      : await loadFactorySnapshot(db);
    // Initialization or a concurrent commit may have changed the business head.
    if (!head.exists) head = await getFactoryHead(db);
    if (snapshot.version !== head.version || snapshot.updatedAt !== head.updatedAt ||
      (isRowStorageMarker(snapshot.raw) ? snapshot.raw : null) !== head.marker) {
      head = await getFactoryHead(db);
      continue;
    }
    const leads = [];
    let cursor = 0;
    // Intake is insert-only; cap this read at the observed rowid even if new
    // leads arrive. A later poll will discover those new rowids immediately.
    while (cursor < head.inquiryRevision) {
      const { results = [] } = await db.prepare(
        'SELECT rowid AS cursor_id,* FROM inquiries WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT 250'
      ).bind(cursor, head.inquiryRevision).all();
      for (const { cursor_id, ...row } of results) {
        cursor = cursor_id;
        leads.push(row);
      }
      if (results.length < 250) break;
    }
    const finalHead = await getFactoryHead(db);
    // Status changes to intake rows use business CAS; retry if that changed.
    if (!sameBusinessHead(head, finalHead)) { head = finalHead; continue; }
    snapshot.data.inquiries = mergeInquiries(snapshot.data.inquiries || [], leads.reverse());
    snapshot.inquiryRevision = head.inquiryRevision;
    // Do not cache a historical intake revision published concurrently.
    if (sameHead(head, finalHead)) putCached(db, head, snapshot);
    return snapshot;
  }
  throw Error('Please retry after pending saves finish.');
}
