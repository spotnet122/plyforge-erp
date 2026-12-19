import { round2 } from './plywoodMath.js';

export function purchaseValue(value, label, minimum = 0) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < minimum || n !== round2(n) || !Number.isSafeInteger(Math.round(n * 100))) {
    throw new Error(`Enter a valid ${label} of at least ${minimum}, with up to two decimal places.`);
  }
  return n;
}

export function orderStatus(order) {
  if (order.closedOn) return 'Closed';
  if (order.items.every((item) => item.receivedQty >= item.qty)) return 'Received';
  if (order.items.some((item) => item.receivedQty > 0)) return 'Part received';
  return 'Open';
}

export function purchaseShortages(data) {
  const incoming = new Map();
  for (const order of data.purchaseOrders || []) {
    if (order.closedOn) continue;
    for (const item of order.items) {
      incoming.set(item.rawId, (incoming.get(item.rawId) || 0) + item.qty - item.receivedQty);
    }
  }
  return data.rawMaterials.flatMap((raw) => {
    const outstanding = round2(incoming.get(raw.id) || 0);
    const short = round2(raw.minQty - raw.stockQty - outstanding);
    return short > 0 ? [{ raw, outstanding, short }] : [];
  });
}

const key = (v) => String(v ?? '').trim().toLowerCase();
export function purchaseComparables(entries, spec) {
  return (entries || []).filter((bill) => bill.rawId === spec.rawId
    && key(bill.unit) === key(spec.unit)
    && key(bill.purchaseDetails?.grade) === key(spec.grade)
    && key(bill.purchaseDetails?.thickness) === key(spec.thickness)
    && Number(bill.qty) > 0
  ).sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')));
}
export function receiptRates({ qty, rejectedQty, rate, freight, usableQty }) {
  const accepted = Number(qty || 0);
  const rejected = Number(rejectedQty || 0);
  const cost = accepted * Number(rate || 0) + Number(freight || 0);
  return {
    quoted: Number(rate || 0),
    landed: accepted > 0 ? cost / accepted : null,
    rejectPct: accepted + rejected > 0 ? rejected / (accepted + rejected) * 100 : null,
    usable: Number(usableQty) > 0 && Number(usableQty) <= accepted ? cost / Number(usableQty) : null,
  };
}
