import { todayISO } from './plywoodMath.js';

// Before shipment tracking, invoices were the only dispatch record. Older credit
// notes reduce the quantity available when an operator starts tracking a bill.
export function dispatchLines(bill, creditNotes) {
  const byProduct = new Map();
  for (const item of bill.items || []) {
    if (!byProduct.has(item.productId)) {
      byProduct.set(item.productId, {
        productId: item.productId, name: item.name || item.productId, billed: 0,
        sent: 0, delivered: 0, creditedBefore: 0, creditedAfter: 0,
      });
    }
    byProduct.get(item.productId).billed += Number(item.qty);
  }
  const shipments = (bill.shipments || []).filter((shipment) => shipment.status !== 'CANCELLED');
  for (const shipment of shipments) {
    for (const item of shipment.items) {
      const line = byProduct.get(item.productId);
      if (!line) continue;
      line.sent += item.qty;
      if (shipment.status === 'DELIVERED') line.delivered += item.qty;
    }
  }
  for (const note of creditNotes || []) {
    if (note.origBillNumber !== bill.billNumber) continue;
    for (const item of note.items || []) {
      const line = byProduct.get(item.productId);
      if (line) line[note.fromTrackedDelivery ? 'creditedAfter' : 'creditedBefore'] += Number(item.qty);
    }
  }
  return Array.from(byProduct.values(), (line) => ({
    ...line,
    available: Math.max(0, line.billed - line.creditedBefore - line.sent),
    returnable: Math.max(0, shipments.length
      ? line.delivered - line.creditedAfter
      : line.billed - line.creditedBefore),
  }));
}

export function validateMovementDate(date, earliest) {
  const timestamp = Date.parse(date);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date ||
      date < earliest || date > todayISO()) {
    throw new Error(`Enter a valid date between ${earliest} and today.`);
  }
}
