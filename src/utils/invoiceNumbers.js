// Issued numbers belong to their original invoice, even if its record is no
// longer in the restored working snapshot. Never renumber historical bills.
const keyOf = (number) => String(number ?? '').trim().toUpperCase();

function collect(state, byNumber, byBill) {
  if (!state) return;
  if (state.invoiceNumberHistory !== undefined && !Array.isArray(state.invoiceNumberHistory))
    throw Error('Invalid invoice number history in backup.');
  const add = (number, billId) => {
    const key = keyOf(number);
    if (!key) return;
    const id = billId == null || billId === '' ? null : String(billId);
    const old = byNumber.get(key);
    if (old && old.billId !== id)
      throw Error('Invoice number ' + number + ' belongs to a different invoice. Reconcile the backup before restoring.');
    if (id && byBill.has(id) && byBill.get(id) !== key)
      throw Error('An existing invoice has a different number in this backup. Reconcile before restoring.');
    if (!old) byNumber.set(key, { id: key, billNumber: String(number).trim(), billId: id });
    if (id) byBill.set(id, key);
  };
  for (const row of state.invoiceNumberHistory || []) {
    if (!row || typeof row !== 'object' || !keyOf(row.billNumber))
      throw Error('Invalid invoice number history in backup.');
    add(row.billNumber, row.billId);
  }
  const seenBills = new Set();
  for (const bill of state.bills || []) {
    const number = keyOf(bill.billNumber);
    if (number && seenBills.has(number)) throw Error('Duplicate invoice number ' + bill.billNumber + ' in backup. Reconcile before restoring.');
    if (number) seenBills.add(number);
    add(bill.billNumber, bill.id);
  }
}

function historyOf(...states) {
  const map = new Map(), byBill = new Map();
  for (const state of states) collect(state, map, byBill);
  return map;
}

function floorForPrefix(history, prefix) {
  const key = keyOf(prefix);
  let floor = 1;
  for (const number of history.keys()) {
    if (!number.startsWith(key)) continue;
    const suffix = number.slice(key.length);
    if (!/^\d+$/.test(suffix)) continue;
    const value = Number(suffix);
    if (!Number.isSafeInteger(value) || value >= Number.MAX_SAFE_INTEGER)
      throw Error('Invoice number series exhausted. Choose a new prefix.');
    floor = Math.max(floor, value + 1);
  }
  return floor;
}

// Merge current issuance history before an app-level restore/reset. A backup
// may contain old bill records but cannot erase numbers issued after it.
export function preserveInvoiceNumbers(previous, next) {
  const history = historyOf(previous, next);
  if (!history.size && !previous?.invoiceNumberHistory && !next.invoiceNumberHistory) return next;
  const settings = { ...next.settings };
  for (const [prefixKey, counterKey] of [['gstPrefix', 'nextGstNum'], ['nonGstPrefix', 'nextNonGstNum']]) {
    const configured = Number(settings[counterKey] ?? 1);
    if (!Number.isSafeInteger(configured) || configured < 1) throw Error('Set a valid invoice sequence.');
    const old = Number(previous?.settings?.[counterKey]);
    const samePrefix = previous && keyOf(previous.settings?.[prefixKey]) === keyOf(settings[prefixKey]);
    settings[counterKey] = Math.max(configured, floorForPrefix(history, settings[prefixKey]),
      samePrefix && Number.isSafeInteger(old) && old > 0 ? old : 1);
  }
  return { ...next, settings, invoiceNumberHistory: [...history.values()] };
}

export function allocateInvoiceNumber(state, prefix, configured) {
  const history = historyOf(state);
  let seq = Number(configured);
  if (!Number.isSafeInteger(seq) || seq < 1) throw Error('Set a valid invoice sequence.');
  seq = Math.max(seq, floorForPrefix(history, prefix));
  while (history.has(keyOf(prefix + seq)) && seq < Number.MAX_SAFE_INTEGER) seq++;
  if (seq >= Number.MAX_SAFE_INTEGER) throw Error('Invoice number series exhausted. Choose a new prefix.');
  return seq;
}
