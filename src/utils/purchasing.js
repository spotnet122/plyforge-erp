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
