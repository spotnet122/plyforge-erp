import { encodeState } from './registerPages.js';
import { FactoryStore, operations } from '../src/services/factoryStore.js';
import { validateNewContractorPayments } from '../src/utils/handover.js';
import { canWriteFactoryState } from './rbac.js';

export function executeCommand(data, cmd, user) {
  if (!canWriteFactoryState(user.role) || !operations.includes(cmd.name) || !Array.isArray(cmd.args)) throw Error('Unknown operation.');
  const owner = ['startEmptyFactory', 'importBackupJSON'].includes(cmd.name);
  if (owner && user.role !== 'OWNER') throw Error('Only the owner can restore or reset.');
  const store = new FactoryStore(null, { emptyOnInit: true });
  store.applyRemoteState(data);
  store.command = cmd;
  store[cmd.name](...cmd.args);
  const next = store.data;
  if (!owner) validateNewContractorPayments(data, next);
  JSON.stringify(next, (_, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw Error('Invalid amount or quantity.');
    return v;
  });
  if (Object.hasOwn(next, '_pfPages')) throw Error('This is not an exported backup.');
  return next;
}

// D1 executes the batch as a transaction. Every write checks the same version
// before the final compare-and-swap. Audit ID doubles as a retry receipt.
export async function saveCommand(db, current, state, user, cmd) {
  const now = new Date().toISOString(),
    v = current.version,
    next = v + 1;
  const condition = " WHERE EXISTS(SELECT 1 FROM factory_state WHERE id='main' AND version=?)";
  const stmts = [],
    bind = (sql, ...params) => stmts.push(db.prepare(sql + condition).bind(...params, v));
  const ref = cmd.args[0];
  const label = typeof ref === 'object' && ref ? ref.jobId || ref.billId || ref.partyId || ref.name || ref.amount : '';
  bind(
    'INSERT INTO audit_logs(id,user_id,user_name,user_role,action,summary,ip,created_at) SELECT ?,?,?,?,?,?,?,?',
    'op:' + cmd.id,
    user.id,
    user.name,
    user.role,
    cmd.name,
    ('v' + next + ' ' + (label || '')).slice(0, 160),
    '',
    now
  );
  if (cmd.name === 'updateInquiryStatus') {
    const row = state.inquiries.find((x) => x.id === ref);
    if (row)
      stmts.push(
        db
          .prepare("UPDATE inquiries SET status=? WHERE id=? AND EXISTS(SELECT 1 FROM factory_state WHERE id='main' AND version=?)")
          .bind(row.status, row.id, v)
      );
  }
  const encoded = await encodeState(state);
  const existing = new Set(current.pageIds || []);
  for (const page of encoded.pages)
    if (!existing.has(page.id))
      bind(
        'INSERT OR IGNORE INTO factory_state (id,data_json,version,updated_by,updated_at) SELECT ?,?,?,?,?',
        page.id,
        page.json,
        next,
        user.id,
        now
      );
  const destructive = ['startEmptyFactory', 'importBackupJSON', 'CLOUD_RESTORE'].includes(cmd.name);
  if (next === 2 || next % 5 === 0 || destructive) {
    bind(
      'INSERT INTO factory_backups (id,version,created_by,reason,data_json,created_at) SELECT ?,?,?,?,?,?',
      crypto.randomUUID(),
      destructive ? v : next,
      user.name,
      destructive ? 'Before ' + cmd.name : 'Auto checkpoint',
      destructive ? current.raw : encoded.json,
      now
    );
    stmts.push(
      db
        .prepare(
          'DELETE FROM factory_backups' +
            condition +
            " AND reason IN ('Auto checkpoint','Auto Checkpoint') AND id NOT IN (SELECT id FROM factory_backups WHERE reason IN ('Auto checkpoint','Auto Checkpoint') ORDER BY created_at DESC LIMIT 20)"
        )
        .bind(v)
    );
  }
  stmts.push(
    db
      .prepare("UPDATE factory_state SET data_json=?, version=?, updated_by=?, updated_at=? WHERE id='main' AND version=?")
      .bind(encoded.json, next, user.id, now, v)
  );
  if (next % 25 === 0) {
    // Keep all pages reachable from either the live manifest or a backup.
    stmts.push(
      db
        .prepare(
          "DELETE FROM factory_state WHERE id LIKE 'page:%' AND id NOT IN (SELECT p.value FROM factory_state m,json_each(m.data_json,'$._pfPages') p WHERE m.id='main' UNION SELECT p.value FROM factory_backups b,json_each(b.data_json,'$._pfPages') p) AND updated_at < ?"
        )
        .bind(new Date(Date.now() - 86400000).toISOString())
    );
  }
  const results = await db.batch(stmts);
  return results.at(next % 25 === 0 ? -2 : -1).meta.changes === 1;
}
