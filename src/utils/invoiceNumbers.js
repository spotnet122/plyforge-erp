// Issued numbers belong to their original document, even if its record is no
// longer in the restored working snapshot. Never renumber historical documents.
const keyOf = (number) => String(number ?? '').trim().toUpperCase();

const SERIES_CONFIG = [
  {
    recordsKey: 'bills',
    historyKey: 'invoiceNumberHistory',
    label: 'invoice',
    Label: 'Invoice',
    counters: [
      ['gstPrefix', 'nextGstNum'],
      ['nonGstPrefix', 'nextNonGstNum'],
    ],
  },
  {
    recordsKey: 'quotations',
    historyKey: 'quoteNumberHistory',
    label: 'quotation',
    Label: 'Quotation',
    counters: [['quotePrefix', 'nextQuoteNum']],
  },
  {
    recordsKey: 'creditNotes',
    historyKey: 'creditNoteNumberHistory',
    label: 'credit note',
    Label: 'Credit note',
    counters: [['cnPrefix', 'nextCnNum']],
  },
];

function collectSeries(state, cfg, byNumber, byDoc) {
  if (!state) return;
  const { recordsKey, historyKey, label, Label } = cfg;
  if (state[historyKey] !== undefined && !Array.isArray(state[historyKey]))
    throw Error(`Invalid ${label} number history in backup.`);
  const add = (number, docId) => {
    const key = keyOf(number);
    if (!key) return;
    const id = docId == null || docId === '' ? null : String(docId);
    const old = byNumber.get(key);
    if (old && old.billId !== id)
      throw Error(`${Label} number ${number} belongs to a different ${label}. Reconcile the backup before restoring.`);
    if (id && byDoc.has(id) && byDoc.get(id) !== key)
      throw Error(`An existing ${label} has a different number in this backup. Reconcile before restoring.`);
    if (!old) byNumber.set(key, { id: key, billNumber: String(number).trim(), billId: id });
    if (id) byDoc.set(id, key);
  };
  for (const row of state[historyKey] || []) {
    if (!row || typeof row !== 'object' || !keyOf(row.billNumber))
      throw Error(`Invalid ${label} number history in backup.`);
    add(row.billNumber, row.billId);
  }
  const seen = new Set();
  for (const doc of state[recordsKey] || []) {
    const number = keyOf(doc.billNumber);
    if (number && seen.has(number))
      throw Error(`Duplicate ${label} number ${doc.billNumber} in backup. Reconcile before restoring.`);
    if (number) seen.add(number);
    add(doc.billNumber, doc.id);
  }
}

function historyOfSeries(cfg, ...states) {
  const map = new Map(), byDoc = new Map();
  for (const state of states) collectSeries(state, cfg, map, byDoc);
  return map;
}

function floorForPrefix(history, prefix, Label = 'Invoice') {
  const key = keyOf(prefix);
  let floor = 1;
  for (const number of history.keys()) {
    if (!number.startsWith(key)) continue;
    const suffix = number.slice(key.length);
    if (!/^\d+$/.test(suffix)) continue;
    const value = Number(suffix);
    if (!Number.isSafeInteger(value) || value >= Number.MAX_SAFE_INTEGER)
      throw Error(`${Label} number series exhausted. Choose a new prefix.`);
    floor = Math.max(floor, value + 1);
  }
  return floor;
}

// Merge current issuance history before an app-level restore/reset. A backup
// may contain old records but cannot erase numbers issued after it.
export function preserveInvoiceNumbers(previous, next) {
  let out = next;
  let settings = null;
  for (const cfg of SERIES_CONFIG) {
    const history = historyOfSeries(cfg, previous, next);
    const hasField = Boolean(previous?.[cfg.historyKey] || next?.[cfg.historyKey]);
    if (!history.size && !hasField) continue;
    if (!settings) settings = { ...next.settings };
    for (const [prefixKey, counterKey] of cfg.counters) {
      const configured = Number(settings[counterKey] ?? 1);
      if (!Number.isSafeInteger(configured) || configured < 1) throw Error(`Set a valid ${cfg.label} sequence.`);
      const old = Number(previous?.settings?.[counterKey]);
      const samePrefix = previous && keyOf(previous.settings?.[prefixKey]) === keyOf(settings[prefixKey]);
      settings[counterKey] = Math.max(
        configured,
        floorForPrefix(history, settings[prefixKey], cfg.Label),
        samePrefix && Number.isSafeInteger(old) && old > 0 ? old : 1
      );
    }
    if (out === next) out = { ...next };
    out[cfg.historyKey] = [...history.values()];
  }
  if (settings) out.settings = settings;
  return out;
}

function allocateForSeries(cfg, state, prefix, configured) {
  const history = historyOfSeries(cfg, state);
  let seq = Number(configured);
  if (!Number.isSafeInteger(seq) || seq < 1) throw Error(`Set a valid ${cfg.label} sequence.`);
  seq = Math.max(seq, floorForPrefix(history, prefix, cfg.Label));
  while (history.has(keyOf(prefix + seq)) && seq < Number.MAX_SAFE_INTEGER) seq++;
  if (seq >= Number.MAX_SAFE_INTEGER) throw Error(`${cfg.Label} number series exhausted. Choose a new prefix.`);
  return seq;
}

export const allocateInvoiceNumber = (state, prefix, configured) => allocateForSeries(SERIES_CONFIG[0], state, prefix, configured);
export const allocateQuoteNumber = (state, prefix, configured) => allocateForSeries(SERIES_CONFIG[1], state, prefix, configured);
export const allocateCreditNoteNumber = (state, prefix, configured) => allocateForSeries(SERIES_CONFIG[2], state, prefix, configured);
