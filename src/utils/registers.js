import { round2 } from './plywoodMath.js';
function stockMovements(data) {
  const events = new Map();
  function add(id, date, kind, qty) {
    if (!id || !Number(qty)) return;
    if (!events.has(id)) events.set(id, []);
    events.get(id).push({ date, kind, qty: Number(qty) });
  }
  for (const b of data.productionBatches || []) {
    add(b.productId, b.date, 'produced', b.aGradeSheets);
    add(b.bGradeProductId, b.date, 'produced', b.bGradeSheets);
  }
  for (const j of data.contractJobs || [])
    if (['APPROVED', 'SETTLED'].includes(j.status))
      for (const o of j.outputs) add(o.productId, j.approvedOn || j.receivedOn || j.date, 'produced', o.goodQty);
  for (const q of data.qualityDispositions || []) add(q.productId, q.completedOn || q.date, 'produced', q.recoveredQty);
  for (const a of data.stockAdjustments || []) add(a.productId, a.date, 'adjusted', a.delta);
  for (const c of data.challans || []) {
    add(c.productId, c.date, 'dispatched', c.qty);
    if (c.status !== 'OUT') add(c.productId, c.closedOn || c.date, 'returned', c.qty);
  }
  const notes = new Map();
  for (const c of data.creditNotes || []) {
    if (!notes.has(c.origBillNumber)) notes.set(c.origBillNumber, []);
    notes.get(c.origBillNumber).push(c);
  }
  for (const b of data.bills || []) {
    const left = new Map();
    for (const i of b.items || []) {
      add(i.productId, b.date, 'dispatched', i.qty);
      left.set(i.productId, (left.get(i.productId) || 0) + Number(i.qty));
    }
    for (const c of notes.get(b.billNumber) || [])
      for (const i of c.items || []) {
        add(i.productId, c.date, 'returned', i.qty);
        left.set(i.productId, (left.get(i.productId) || 0) - Number(i.qty));
      }
    if (b.status === 'VOID') for (const [id, qty] of left) add(id, b.voidedOn || b.date, 'returned', qty);
  }
  return events;
}

const netMovement = (x) => x.kind === 'dispatched' ? -x.qty : x.qty;

// Evaluate the proposed outgoing quantity against each day's closing balance,
// not just the present quantity. A later receipt cannot fund an earlier sale.
export function assertStockAvailableOnDate(data, date, quantities) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !Number.isFinite(Date.parse(date)) || new Date(Date.parse(date)).toISOString().slice(0, 10) !== date) {
    throw Error('Choose a valid stock movement date.');
  }
  const events = stockMovements(data);
  for (const product of data.finishedProducts || []) {
    const required = Number(quantities[product.id] || 0);
    if (!required) continue;
    const movements = events.get(product.id) || [];
    const dayChanges = new Map();
    // Legacy stock has no dated opening entry; infer only the undated opening balance.
    let balance = product.openingStock == null ? Number(product.sheetStock || 0) - movements.reduce((sum, x) => sum + netMovement(x), 0) : 0;
    const add = (day, delta) => {
      if (!day) { balance += delta; return; }
      dayChanges.set(day, (dayChanges.get(day) || 0) + delta);
    };
    if (product.openingStock != null) add(product.createdOn, Number(product.openingStock));
    for (const movement of movements) add(movement.date, netMovement(movement));
    add(date, 0);
    for (const day of [...dayChanges.keys()].sort()) {
      balance += dayChanges.get(day);
      if (day >= date && balance + 1e-9 < required) {
        throw Error(product.name + ' has only ' + Math.max(0, round2(balance)) + ' available on ' + day + '. Choose the correct date or record the earlier stock receipt first.');
      }
    }
  }
}

export function stockRegister(data, from, to) {
  const events = stockMovements(data);
  return data.finishedProducts.map((p) => {
    const list = events.get(p.id) || [];
    const net = (x) => (x.kind === 'dispatched' ? -x.qty : x.qty);
    const legacy = p.openingStock == null;
    let opening = legacy ? Number(p.sheetStock) - list.reduce((v, x) => v + net(x), 0) : 0;
    if (!legacy) list.push({ date: p.createdOn, kind: 'adjusted', qty: p.openingStock });
    const totals = { produced: 0, adjusted: 0, dispatched: 0, returned: 0 };
    for (const x of list) {
      if (x.date < from) opening += net(x);
      else if (x.date <= to) totals[x.kind] += x.qty;
    }
    const closing = opening + totals.produced + totals.adjusted + totals.returned - totals.dispatched;
    return {
      id: p.id,
      name: [p.name, p.thickness, p.design, p.skuCode].filter(Boolean).join(' · '),
      size: p.sizeId.replace('x', '×'),
      opening,
      legacy,
      ...totals,
      closing,
    };
  });
}
export function jobPortion(job, output, products) {
  const weight = (o) =>
    Number(o.goodQty || 0) *
    (job.costBasis === 'AREA' ? Number(products.find((p) => p.id === o.productId)?.sqftPerSheet || 32) : 1);
  const total = job.outputs.reduce((n, o) => n + weight(o), 0);
  return total ? ((Number(job.rawCost || 0) + Number(job.charge || 0) + Number(job.overhead || 0)) * weight(output)) / total : 0;
}
export function allocatePress(map, b) {
  const total = Number(b.aGradeSheets || 0) + (b.bGradeProductId ? Number(b.bGradeSheets || 0) : 0);
  for (const [id, qty] of [
    [b.productId, b.aGradeSheets],
    [b.bGradeProductId, b.bGradeSheets],
  ]) {
    if (!id || !Number(qty)) continue;
    const entry = map.get(id) || { qty: 0, cost: 0 };
    entry.qty += Number(qty);
    entry.cost += (Number(b.totalBatchCost || 0) * Number(qty)) / total;
    map.set(id, entry);
  }
}
export function plannedDemand(products, orders, jobs, asOf) {
  const deadline = new Date(Date.parse(asOf) + 6 * 86400000).toISOString().slice(0, 10);
  const demand = new Map();
  let openOrderQty = 0,
    restockQty = 0,
    uncovered = 0,
    covered = 0,
    laterQty = 0;
  for (const o of orders)
    for (const i of o.items || []) {
      const qty = Math.max(0, Number(i.qty) - Number(i.billedQty || 0));
      if (o.deliveryDate && o.deliveryDate > deadline) {
        laterQty += qty;
        continue;
      }
      openOrderQty += qty;
      demand.set(i.productId, (demand.get(i.productId) || 0) + qty);
    }
  for (const p of products) {
    const available = Math.max(0, Number(p.sheetStock || 0) - Number(p.reservedQty || 0));
    const need = demand.get(p.id) || 0;
    // Only approved goods are part of available stock. Never promise pending QC.
    covered += Math.min(need, available);
    uncovered += Math.max(0, need - available);
    restockQty += Math.max(0, Number(p.minStock || 0) - Math.max(0, available - need));
    demand.delete(p.id);
  }
  uncovered += [...demand.values()].reduce((s, x) => s + x, 0);
  return { totalDemand: round2(uncovered + restockQty), openOrderQty, restockQty, covered, laterQty, deadline };
}
