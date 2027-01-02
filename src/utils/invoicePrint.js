import { round2 } from './plywoodMath.js';

const ISSUER_FIELDS = [
  'factoryName', 'shortTag', 'gstin', 'stateCode', 'address', 'phone', 'email',
  'bankName', 'accountNo', 'ifsc', 'invoiceTerms', 'hsnCode',
];

// Copy only the document-facing settings when the document is issued. Do not
// retain a mutable reference to the factory's current settings.
export function snapshotInvoiceIssuer(settings = {}) {
  return Object.fromEntries(ISSUER_FIELDS.map((key) => [key, String(settings[key] ?? '')]));
}

export function missingInvoiceIssuerFields(profile = {}, taxDoc = true) {
  const missing = [];
  if (!String(profile.factoryName ?? '').trim()) missing.push('factory name');
  if (!String(profile.address ?? '').trim()) missing.push('factory address');
  const state = String(profile.stateCode ?? '').trim();
  if (!/^\d{2}$/.test(state)) missing.push('two-digit factory state code');
  if (taxDoc) {
    const gstin = String(profile.gstin ?? '').trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) missing.push('15-character GSTIN');
    else if (/^\d{2}$/.test(state) && !gstin.startsWith(state)) missing.push('matching GSTIN and state code');
  }
  return missing;
}

export function resolveInvoiceIssuer(bill, settings = {}) {
  const hasSnapshot = bill?.issuer && typeof bill.issuer === 'object' && !Array.isArray(bill.issuer);
  return {
    issuer: snapshotInvoiceIssuer(hasSnapshot ? bill.issuer : settings),
    isLegacyIssuer: !hasSnapshot,
  };
}

export function invoiceItemType(item = {}) {
  const type = String(item.productType ?? item.specifications?.grade ?? item.grade ?? '').toUpperCase();
  if (type.includes('DOOR') || (!type && (item.specifications?.doorType || /\bdoors?\b/i.test(item.name || '')))) return 'Door';
  if (/PLYWOOD|PLY|BWP|BWR|MR-COM|BLOCKBOARD|SHEET/.test(type)) return 'Plywood';
  // Historic rows without a class can still be identified by a clear product
  // name. Otherwise prefer neutral wording rather than an invented unit.
  if (item.specifications?.doorType || /\bdoors?\b/i.test(item.name || '')) return 'Door';
  if (/plywood|blockboard|\bpanel\b|\bsheet\b/i.test(item.name || '')) return 'Plywood';
  return 'Item';
}

export function invoiceItemUnit(item) {
  const kind = invoiceItemType(item);
  return kind === 'Door' ? 'Door' : kind === 'Plywood' ? 'Sheet' : 'Piece';
}

export function invoiceQuantityUnit(items = []) {
  const units = new Set(items.map(invoiceItemUnit));
  return units.size === 1 ? [...units][0] : 'Piece';
}

export function invoiceDescription(items = []) {
  const kinds = new Set(items.map(invoiceItemType));
  const [kind] = [...kinds];
  return kinds.size === 1 && kind !== 'Item' ? `${kind} Description & Size` : 'Product Description & Size';
}

// Credit notes are separate records and the original invoice's face value
// stays unchanged. Display the applied balance and actual/pending refunds
// separately. Old notes without split metadata are deliberately not inferred.
export function invoiceCreditSummary(bill, notes = []) {
  const related = bill?.billType === 'CREDIT_NOTE'
    ? (bill.status === 'VOID' ? [] : [notes.find((note) => note.id === bill.id) || bill]).filter((n) => n.status !== 'VOID')
    : notes.filter((note) => bill && note.status !== 'VOID' && note.origBillNumber === bill.billNumber);
  const entries = related.map((note) => {
    const value = round2(Number(note.grandTotal || 0));
    const hasSplit = note.appliedToBalance != null && note.refundDue != null;
    const applied = hasSplit ? round2(Number(note.appliedToBalance || 0)) : null;
    const refundDue = hasSplit ? round2(Number(note.refundDue || 0)) : null;
    const refundPaid = note.refundPaid != null ? round2(Number(note.refundPaid || 0)) : null;
    return {
      number: note.billNumber, date: note.date, value, applied, refundDue, refundPaid,
      pending: refundDue != null && refundPaid != null ? Math.max(0, round2(refundDue - refundPaid)) : null,
    };
  });
  return {
    entries,
    creditTotal: round2(entries.reduce((sum, entry) => sum + entry.value, 0)),
    allDetailed: entries.every((entry) => entry.applied != null && entry.refundPaid != null),
  };
}
