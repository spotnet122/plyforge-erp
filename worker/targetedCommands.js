import { preserveInvoiceNumbers } from '../src/utils/invoiceNumbers.js';
import { createEmptyFactoryData } from '../src/data/emptyFactoryData.js';
import { isRowStorageMarker, MAX_RECORD_BYTES } from './factorySnapshot.js';
import { getFactoryHead } from './factoryStateCache.js';
import { filterFactoryStateForUser } from './rbac.js';
import { executeCommand } from './transactions.js';

// The proof is written only by the full, validated save path. In particular,
// FactoryStore._save has already reconciled all invoice/quote/CN histories,
// validated global counters and normalized the complete data. Never infer
// this from the existence of normalized D1 rows alone. Bump the proof version
// if a future release changes save-time normalization or these dependencies.
export const TARGETED_PROOF_VERSION = 1;

export function makeTargetedMarker(writeToken) {
  return JSON.stringify({ __storage: 'rows', writeToken, targetedV: TARGETED_PROOF_VERSION });
}

const OPERATIONS = Object.freeze({
  addExpense: { collection: 'expenses', args: 1 },
  addParty: { collection: 'parties', args: 1 },
  updateFinishedRate: { collection: 'finishedProducts', args: 2 },
});
const encoder = new TextEncoder();
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const projection = user => user.role === 'OWNER' ? 'owner-v1' : 'operator-v1';
const response = (body, status=200) => ({body,status});
const plainRecord = value => value && typeof value === 'object' && !Array.isArray(value);

// Full executeCommand may return without _save (e.g. a no-op void). Certify
// only if running the global number-preservation rule again is a no-op.
export function hasCanonicalTargetedState(state) {
  try {
    if (!plainRecord(state?.settings)) return false;
    const historyKeys=['invoiceNumberHistory','quoteNumberHistory','creditNoteNumberHistory'];
    if (!historyKeys.every(key=>Array.isArray(state[key]))) return false;
    const canonical=preserveInvoiceNumbers(state,state);
    return same(canonical.settings,state.settings) && historyKeys.every(key=>same(canonical[key],state[key]));
  } catch { return false; }
}
export function hasTargetedProof(raw) {
  if (!isRowStorageMarker(raw)) return false;
  try { return JSON.parse(raw).targetedV === TARGETED_PROOF_VERSION; }
  catch { return false; }
}
const hasProof = head => Boolean(head?.exists && hasTargetedProof(head.marker));

async function commandReceipt(db, cmd) {
  return db.prepare('SELECT user_id FROM audit_logs WHERE id=?').bind('op:' + cmd.id).first();
}

async function replayOrConflict(db, cmd, user) {
  const receipt = await commandReceipt(db, cmd);
  if (!receipt) return null;
  if (receipt.user_id !== user.id)
    return response({error:'Newer records exist. Review your saved draft before entering it again.'},409);
  const head = await getFactoryHead(db);
  return response({reload:true,version:head.version,inquiryRevision:head.inquiryRevision,stateProjection:projection(user)});
}

function prependSort(firstSort) {
  if (firstSort == null) return 0;
  const n = Number(firstSort), proposed = n - 1;
  return Number.isFinite(n) && Number.isFinite(proposed) && proposed < n ? proposed : null;
}

async function prepareInput(db, spec, cmd, nextId) {
  const partial = createEmptyFactoryData();
  const collection = spec.collection;
  if (cmd.name === 'addExpense') {
    // No historical expense content participates in validation. Use indexed
    // edge lookup and collision test, without fetching the entire register.
    const row = await db.prepare(`SELECT
      (SELECT sort_index FROM factory_records WHERE collection=? ORDER BY sort_index,record_id LIMIT 1) AS first_sort,
      EXISTS(SELECT 1 FROM factory_records WHERE collection=? AND record_id=?) AS collision`)
      .bind(collection,collection,nextId).first();
    if (Number(row?.collision)) return null;
    const sortIndex = prependSort(row?.first_sort);
    if (sortIndex === null) return null;
    return {partial,sortIndex,position:0};
  }
  if (cmd.name === 'addParty') {
    // contactMobile uses each existing phone, including legacy punctuation.
    // Fetch only those values, never unrelated customer or financial records.
    const {results=[]} = await db.prepare(`SELECT record_id,sort_index,
      json_extract(data_json,'$.phone') AS phone,json_type(data_json,'$.phone') AS phone_type
      FROM factory_records WHERE collection=? ORDER BY sort_index,record_id`).bind(collection).all();
    if (results.some((row,i) => row.record_id===nextId ||
        (row.phone_type != null && !['text','null'].includes(row.phone_type)) ||
        (i && !(Number(row.sort_index)>Number(results[i-1].sort_index))))) return null;
    const sortIndex = prependSort(results[0]?.sort_index);
    if (sortIndex === null) return null;
    // The only used property is phone. Null and missing are equivalent to the
    // real contactMobile coercion. This is not written back to storage.
    partial.parties = results.map(row=>({phone:row.phone}));
    return {partial,sortIndex,position:0};
  }
  if (cmd.name === 'updateFinishedRate') {
    // Rate changes are isolated to the SKU master; old invoices and costs are
    // immutable. Read this one collection to establish exact order/identity.
    const {results=[]} = await db.prepare('SELECT record_id,sort_index,data_json FROM factory_records WHERE collection=? ORDER BY sort_index,record_id').bind(collection).all();
    const rows = results.map(row=>JSON.parse(row.data_json));
    if (rows.some((row,i) => !plainRecord(row) || row.id!==results[i].record_id ||
        (i && !(Number(results[i].sort_index)>Number(results[i-1].sort_index))))) return null;
    partial.finishedProducts = rows;
    const position = rows.findIndex(row=>row.id===cmd.args[0]);
    return {partial,position,existing:position<0?null:results[position]};
  }
  return null;
}

function unchangedOutside(before, after, collection) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if (key === collection) continue;
    if (key === 'settings') {
      const settingsKeys = new Set([...Object.keys(before.settings),...Object.keys(after.settings)]);
      for (const k of settingsKeys) if (!same(before.settings[k],after.settings[k])) return false;
    } else if (!same(before[key],after[key])) return false;
  }
  return true;
}

/**
 * Return null to use the existing full authoritative command path. Only this
 * narrow allowlist uses partial dependency inputs, and never on a legacy,
 * unproved, checkpoint or mismatched client revision. No partial snapshot
 * reaches backup/restore or arbitrary billing/payment execution.
 */
export async function tryTargetedCommand(db,{head,user,body}) {
  const cmd = body?.command;
  if (!body || body.compact!==true || body.deltaFormat!==2 || !cmd ||
      !Object.hasOwn(OPERATIONS,cmd.name) || !/^[a-f0-9-]{36}$/.test(cmd.id||'') ||
      !['OWNER','OPERATOR'].includes(user?.role) ||
      body.stateProjection!==projection(user) || !hasProof(head)) return null;
  const spec = OPERATIONS[cmd.name];
  // Retried commands remain idempotent even if the acknowledged version is old.
  const replay = await replayOrConflict(db,cmd,user);
  if (replay) return replay;
  if (body.expectedVersion!==head.version || body.inquiryRevision!==head.inquiryRevision ||
      !Array.isArray(cmd.args) || cmd.args.length!==spec.args) return null;
  const nextVersion = head.version+1;
  if (!Number.isSafeInteger(nextVersion) || nextVersion===2 || nextVersion%5===0) return null;
  const nextId=cmd.id+'-1';
  let input;
  try { input=await prepareInput(db,spec,cmd,nextId); }
  catch { return null; } // Unsupported/corrupt legacy shape is handled by full validation.
  if (!input) return null;
  const checkedHead=await getFactoryHead(db);
  if(checkedHead.version!==head.version||checkedHead.marker!==head.marker) {
    return await replayOrConflict(db,cmd,user) || response({error:'Another user saved first. Review the pending change.'},409);
  }
  let next;
  try { next=executeCommand(input.partial,cmd,user); }
  catch (e) { return response({error:e.message},e?.status===403?403:400); }
  if (!unchangedOutside(input.partial,next,spec.collection)) return null;

  const prevRows=input.partial[spec.collection], nextRows=next[spec.collection];
  let data, recordId, sortIndex, position, removeCount, write;
  if (cmd.name==='addExpense'||cmd.name==='addParty') {
    if (nextRows.length!==prevRows.length+1 || nextRows[0]?.id!==nextId ||
        !nextRows.slice(1).every((row,i)=>same(row,prevRows[i]))) return null;
    data=nextRows[0];recordId=nextId;sortIndex=input.sortIndex;position=0;removeCount=0;write=true;
  } else {
    position=input.position;
    if(position<0||!input.existing||nextRows.length!==prevRows.length||
        !nextRows.every((row,i)=>i===position||same(row,prevRows[i]))||
        nextRows[position]?.id!==input.existing.record_id) return null;
    data=nextRows[position];recordId=input.existing.record_id;sortIndex=Number(input.existing.sort_index);
    removeCount=1;write=!same(data,prevRows[position]);
  }
  const raw=JSON.stringify(data);
  if(encoder.encode(raw).byteLength>MAX_RECORD_BYTES)return null;
  const projected=filterFactoryStateForUser({[spec.collection]:[data]},user)?.[spec.collection]?.[0];
  if(!projected)return null;
  const delta={set:[],splice:write?[[spec.collection,position,removeCount,[projected]]]:[],remove:[]};
  if(encoder.encode(JSON.stringify(delta)).byteLength>96000)return null;

  const now=new Date().toISOString(),marker=makeTargetedMarker(crypto.randomUUID());
  const guard="EXISTS (SELECT 1 FROM factory_state WHERE id='main' AND version=? AND data_json=?)";
  const ref=cmd.args[0];
  const label=typeof ref==='object'&&ref?ref.jobId||ref.billId||ref.partyId||ref.name||ref.amount:ref;
  const statements=[
    db.prepare("UPDATE factory_state SET data_json=?,version=?,updated_by=?,updated_at=? WHERE id='main' AND version=? AND data_json=?")
      .bind(marker,nextVersion,user.id,now,head.version,head.marker),
    db.prepare(`INSERT INTO audit_logs(id,user_id,user_name,user_role,action,summary,ip,created_at)
      SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`)
      .bind('op:'+cmd.id,user.id,user.name,user.role,cmd.name,('v'+nextVersion+' '+(label||'')).slice(0,160),'',now,nextVersion,marker),
  ];
  if(write) {
    if(removeCount===0) {
      statements.push(db.prepare(`INSERT INTO factory_records(collection,record_id,sort_index,data_json,updated_at)
        SELECT ?,?,?,?,? WHERE ${guard}`).bind(spec.collection,recordId,sortIndex,raw,now,nextVersion,marker));
    } else {
      statements.push(db.prepare(`UPDATE factory_records SET data_json=?,updated_at=? WHERE collection=? AND record_id=? AND ${guard}`)
        .bind(raw,now,spec.collection,recordId,nextVersion,marker));
    }
  }
  let result;
  try { result=await db.batch(statements); }
  catch(err) {
    // Same-command races can encounter the unique receipt. The entire batch
    // rolled back, so never acknowledge a write unless a valid receipt exists.
    const duplicate=await replayOrConflict(db,cmd,user);
    if(duplicate)return duplicate;
    throw err;
  }
  if(Number(result?.[0]?.meta?.changes)!==1) {
    const duplicate=await replayOrConflict(db,cmd,user);
    return duplicate || response({error:'Another user saved first. Review the pending change.'},409);
  }
  return response({delta,baseVersion:head.version,version:nextVersion,
    inquiryRevision:head.inquiryRevision,stateProjection:projection(user),writeMode:'targeted-rows'});
}
