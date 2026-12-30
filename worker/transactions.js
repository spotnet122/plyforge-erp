import { buildChunkedBackupStatements, buildRowDiffStatements, makeRowStorageMarker } from './factorySnapshot.js';
import { FactoryStore, operations } from '../src/services/factoryStore.js';
import { validateNewContractorPayments } from '../src/utils/handover.js';
import { canRunCommand, canWriteFactoryState } from './rbac.js';

export function executeCommand(data, cmd, user) {
  if (!canWriteFactoryState(user.role) || !operations.includes(cmd.name) || !Array.isArray(cmd.args))
    throw Error('Unknown operation.');
  const owner = ['startEmptyFactory', 'importBackupJSON'].includes(cmd.name);
  if (!canRunCommand(user.role, cmd.name)) {
    const err = new Error(owner ? 'Only the owner can restore or reset.' : 'Only the owner can perform this action.');
    err.status = 403;
    throw err;
  }
  if (user.role !== 'OWNER' && cmd.name === 'addFinishedProduct' && Number(cmd.args[0]?.prodCostPerSqFt || 0) !== 0) {
    const err = new Error('Only the owner can specify production cost.');
    err.status = 403;
    throw err;
  }
  const store = new FactoryStore(null, { emptyOnInit: true });
  store.applyRemoteState(data);
  store.command = cmd;
  if (cmd.name === 'approveContractJob' && store.contractJobReview(cmd.args[0]).length && user.role !== 'OWNER') {
    const err = new Error('Only the owner can review and approve production with a warning.');
    err.status = 403;
    throw err;
  }
  if (cmd.name === 'voidBill') store.voidBill(cmd.args[0], cmd.args[1], user.name);
  else store[cmd.name](...cmd.args);
  const next = store.data;
  if (!owner) validateNewContractorPayments(data, next);
  JSON.stringify(next, (_, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw Error('Invalid amount or quantity.');
    return v;
  });
  if (Object.hasOwn(next, '_pfPages')) throw Error('This is not an exported backup.');
  if (Object.hasOwn(next, '__storage')) throw Error('This is not an exported backup.');
  return next;
}
function dataForReference(data, cmd) {
  if (cmd.name !== 'voidBill') return '';
  const bill = data.bills.find((b) => b.id === cmd.args[0]);
  return bill ? [bill.billNumber, bill.id, bill.status + ' → VOID', String(cmd.args[1])].join(' ') : '';
}
// D1 executes the batch as a single atomic transaction. The CAS UPDATE on
// factory_state runs first with a unique writeToken marker; every subsequent
// record, audit receipt, inquiry, and chunked backup write checks that exact
// (version, writeToken) so concurrent stale writes touch zero rows.
export async function saveCommand(db, current, state, user, cmd, {validated = false} = {}) {
  const now = new Date().toISOString();
  const v = current.version;
  const next = v + 1;
  const marker = makeRowStorageMarker(crypto.randomUUID(), validated);
  const destructive = ['startEmptyFactory', 'importBackupJSON', 'CLOUD_RESTORE'].includes(cmd.name);
  const guard = "EXISTS (SELECT 1 FROM factory_state WHERE id = 'main' AND version = ? AND data_json = ?)";

  const stmts = [
    db
      .prepare(
        "UPDATE factory_state SET data_json = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = 'main' AND version = ?"
      )
      .bind(marker, next, user.id, now, v),
  ];

  const ref = cmd.args[0];
  const before = dataForReference(current.data, cmd);
  const label =
    before || (typeof ref === 'object' && ref ? ref.jobId || ref.billId || ref.partyId || ref.name || ref.amount : ref);
  stmts.push(
    db
      .prepare(
        `INSERT INTO audit_logs(id, user_id, user_name, user_role, action, summary, ip, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`
      )
      .bind(
        'op:' + cmd.id,
        user.id,
        user.name,
        user.role,
        cmd.name,
        ('v' + next + ' ' + (label || '')).slice(0, 160),
        '',
        now,
        next,
        marker
      )
  );

  // Public enquiries also live in the public-intake table. Keep that status in
  // sync when a quote is successfully saved, in the same guarded transaction.
  if (['updateInquiryStatus', 'createQuotation'].includes(cmd.name)) {
    const previousInquiries = new Map((current.data.inquiries || []).map((row) => [row.id, row.status]));
    for (const row of state.inquiries || []) {
      if (previousInquiries.has(row.id) && previousInquiries.get(row.id) !== row.status) {
        stmts.push(db.prepare(`UPDATE inquiries SET status = ? WHERE id = ? AND ${guard}`).bind(row.status, row.id, next, marker));
      }
    }
  }

  const { statements: rowStmts } = buildRowDiffStatements(db, {
    prevSnapshot: current,
    nextState: state,
    nextVersion: next,
    marker,
    timestamp: now,
    replaceAll: destructive,
  });
  stmts.push(...rowStmts);

  if (current.isLegacy || next === 2 || next % 5 === 0 || destructive) {
    const { statements: backupStmts } = await buildChunkedBackupStatements(db, {
      id: crypto.randomUUID(),
      version: destructive || current.isLegacy ? v : next,
      createdBy: user.name,
      reason: destructive ? 'Before ' + cmd.name : current.isLegacy ? 'Pre-Row-Upgrade Checkpoint' : 'Auto checkpoint',
      stateData: destructive || current.isLegacy ? current.data : state,
      createdAt: now,
      guardVersion: next,
      guardMarker: marker,
      pruneAutoOnly: true,
    });
    stmts.push(...backupStmts);
  }

  if (current.isLegacy || next % 25 === 0) {
    // Clean up legacy _pfPages rows no longer referenced by any legacy backup.
    stmts.push(
      db
        .prepare(
          `DELETE FROM factory_state
           WHERE id LIKE 'page:%'
             AND id NOT IN (SELECT p.value FROM factory_backups b, json_each(b.data_json, '$._pfPages') p WHERE b.data_json LIKE '%"_pfPages"%' AND p.value IS NOT NULL)
             AND ${guard}`
        )
        .bind(next, marker)
    );
  }

  const results = await db.batch(stmts);
  return Number(results?.[0]?.meta?.changes) === 1;
}
