import { isRowStorageMarker } from './factorySnapshot.js';

// This exact expression and predicate match the partial D1 register-date
// index. Only the four search registers pay the extra index maintenance cost.
const REGISTER_DATE = "CASE WHEN collection='ceoActions' THEN COALESCE(json_extract(data_json,'$.dueDate'),'') ELSE COALESCE(json_extract(data_json,'$.date'),'') END";
const REGISTER_COLLECTIONS = "collection IN ('purchaseBills','contractJobs','ceoActions','bills')";

const KINDS = Object.freeze({
  lots: {
    path: 'purchaseBills',
    date: (col) => `json_extract(${col},'$.date')`,
    status: (col) =>
      `CASE WHEN json_extract(${col},'$.drying.dryQty') IS NULL THEN 'RECEIVED' WHEN COALESCE(json_extract(${col},'$.drying.remainingQty'),0)>0 THEN 'DRY_READY' ELSE 'ISSUED' END`,
    ref: (col) => `json_extract(${col},'$.grnNumber')`,
    party: (col) => `json_extract(${col},'$.supplierName')`,
    name: (col) => `json_extract(${col},'$.rawName')`,
  },
  jobs: {
    path: 'contractJobs',
    date: (col) => `json_extract(${col},'$.date')`,
    status: (col) => `json_extract(${col},'$.status')`,
    ref: (col) => `json_extract(${col},'$.number')`,
    party: (col) => `json_extract(${col},'$.contractorName')`,
    name: (col) => `json_extract(${col},'$.note')`,
  },
  actions: {
    path: 'ceoActions',
    date: (col) => `json_extract(${col},'$.dueDate')`,
    status: (col) => `json_extract(${col},'$.status')`,
    ref: (col) => `json_extract(${col},'$.sourceRef')`,
    party: (col) => `json_extract(${col},'$.owner')`,
    name: (col) => `json_extract(${col},'$.title')`,
  },
  sales: {
    path: 'bills',
    date: (col) => `json_extract(${col},'$.date')`,
    status: (col) => `json_extract(${col},'$.status')`,
    ref: (col) => `json_extract(${col},'$.billNumber')`,
    party: (col) => `json_extract(${col},'$.partyName')`,
    name: (col) => `json_extract(${col},'$.billType')`,
  },
});

export function recordFilters(params) {
  const kind = params.get('kind') || 'lots';
  if (!Object.hasOwn(KINDS, kind)) throw new Error('Choose a valid factory register.');
  const get = (name, limit) => {
    const value = String(params.get(name) || '').trim();
    if (value.length > limit) throw new Error('Filter is too long.');
    return value;
  };
  const from = get('from', 10);
  const to = get('to', 10);
  for (const d of [from, to]) {
    if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d)) {
      throw new Error('Choose a valid date range.');
    }
  }
  if (from && to && from > to) throw new Error('Start date must be on or before the end date.');
  const page = Number(params.get('page') || '1');
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new Error('Choose a valid page.');
  return {
    kind,
    from,
    to,
    page,
    q: get('q', 100).toLowerCase(),
    party: get('party', 100).toLowerCase(),
    status: get('status', 30).toUpperCase(),
  };
}

export async function searchFactoryRecords(db, f) {
  const k = KINDS[f.kind];
  if (!Object.hasOwn(KINDS, f.kind)) throw new Error('Unknown factory register.');
  const rootStmt = db.prepare("SELECT data_json FROM factory_state WHERE id = 'main'");
  const root = typeof rootStmt?.first === 'function' ? await rootStmt.first() : null;

  if (isRowStorageMarker(root?.data_json)) {
    const col = 'data_json';
    const date = k.date(col);
    const status = k.status(col);
    const ref = k.ref(col);
    const party = k.party(col);
    const name = k.name(col);
    const where = ['collection = ?', REGISTER_COLLECTIONS];
    const bind = [k.path];
    // Omitting empty OR predicates allows SQLite to use the expression index
    // as a date range scan. Preserve the previous missing-date semantics.
    if (f.from || f.to) where.push(`${date} IS NOT NULL`);
    if (f.from) { where.push(`(${REGISTER_DATE}) >= ?`); bind.push(f.from); }
    if (f.to) { where.push(`(${REGISTER_DATE}) <= ?`); bind.push(f.to); }
    if (f.status) { where.push(`UPPER(COALESCE(${status},'')) = ?`); bind.push(f.status); }
    if (f.party) { where.push(`instr(lower(COALESCE(${party},'')), ?) > 0`); bind.push(f.party); }
    if (f.q) { where.push(`instr(lower(COALESCE(${ref},'') || ' ' || COALESCE(${party},'') || ' ' || COALESCE(${name},'')), ?) > 0`); bind.push(f.q); }
    const sql = `SELECT ${REGISTER_DATE} AS date, UPPER(COALESCE(${status},'')) AS status,
      COALESCE(${ref},'') AS reference, COALESCE(${party},'') AS party, COALESCE(${name},'') AS name
      FROM factory_records WHERE ${where.join(' AND ')}
      ORDER BY (${REGISTER_DATE}) DESC, sort_index ASC, record_id ASC LIMIT 51 OFFSET ?`;
    const { results = [] } = await db.prepare(sql).bind(...bind, (f.page - 1) * 50).all();
    return { records: results.slice(0, 50), page: f.page, hasMore: results.length > 50 };
  }

  // Fallback for legacy single-row / _pfPages snapshots prior to first save migration.
  const col = 'row.value';
  const date = k.date(col);
  const status = k.status(col);
  const ref = k.ref(col);
  const party = k.party(col);
  const name = k.name(col);
  const sql =
    `SELECT COALESCE(${date},'') AS date, UPPER(COALESCE(${status},'')) AS status, COALESCE(${ref},'') AS reference, COALESCE(${party},'') AS party, COALESCE(${name},'') AS name ` +
    `FROM factory_state s, json_each(s.data_json, ?) row ` +
    `WHERE s.id IN (SELECT 'main' UNION SELECT pg.value FROM factory_state root, json_each(root.data_json,'$._pfPages') pg WHERE root.id='main') AND row.type = 'object' ` +
    `AND (? = '' OR ${date} >= ?) AND (? = '' OR ${date} <= ?) AND (? = '' OR UPPER(COALESCE(${status},'')) = ?) ` +
    `AND (? = '' OR instr(lower(COALESCE(${party},'')), ?) > 0) ` +
    `AND (? = '' OR instr(lower(COALESCE(${ref},'') || ' ' || COALESCE(${party},'') || ' ' || COALESCE(${name},'')), ?) > 0) ` +
    `ORDER BY date DESC, row.key DESC LIMIT 51 OFFSET ?`;
  const { results = [] } = await db
    .prepare(sql)
    .bind('$.' + k.path, f.from, f.from, f.to, f.to, f.status, f.status, f.party, f.party, f.q, f.q, (f.page - 1) * 50)
    .all();
  return { records: results.slice(0, 50), page: f.page, hasMore: results.length > 50 };
}
