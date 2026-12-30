import { round2 } from './plywoodMath.js';

export const sum = (rows, fn) => round2((rows || []).reduce((n, r) => n + Number(fn(r) || 0), 0));
export const credits = (state, bill) => sum(state.creditNotes, (n) => (n.status !== 'VOID' && n.origBillNumber === bill.billNumber ? n.grandTotal : 0));
// Build once for bulk calculations. Preserve transaction order and round only
// the completed per-invoice sum, exactly as the legacy scan did.
export function creditTotalsByBill(creditNotes = []) {
  const index = new Map();
  for (const c of creditNotes) if (c.status !== 'VOID') {
    index.set(c.origBillNumber, (index.get(c.origBillNumber) || 0) + Number(c.grandTotal || 0));
  }
  return index;
}
export const dueFor = (state,bill,index) =>
  bill.status === 'VOID' ? 0 : Math.max(0, round2(bill.grandTotal - (bill.paidAmount || 0) - (index ? round2(index.get(bill.billNumber) || 0) : credits(state,bill))));
export function applyReceipt(data, partyId, value, billId) {
  const amount = Number(value);
  const party = data.parties.find((p) => p.id === partyId);
  if (!party || !Number.isFinite(amount) || amount <= 0 || amount !== round2(amount) || amount > round2(party.balance || 0))
    throw Error('Payment exceeds the customer balance.');
  const creditIndex=creditTotalsByBill(data.creditNotes);
  const queue = data.bills
    .filter((b) => b.partyId === partyId && (!billId || billId === b.id) && dueFor(data, b, creditIndex) > 0)
    .reverse()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let left = amount;
  const allocations = [];
  const applied = new Map();
  for (const bill of queue) {
    if (!left) break;
    const due = dueFor(data, bill, creditIndex),
      part = Math.min(due, left);
    left = round2(left - part);
    allocations.push({ billId: bill.id, billNumber: bill.billNumber, amount: part });
    applied.set(bill.id, {
      ...bill,
      paidAmount: round2(Number(bill.paidAmount || 0) + part),
      status: due === part ? 'PAID' : 'PARTIAL',
    });
  }
  if (billId && left) throw Error('Payment exceeds the invoice balance.');
  return {
    bills: data.bills.map((b) => applied.get(b.id) || b),
    parties: data.parties.map((p) => (p === party ? { ...p, balance: round2(p.balance - amount) } : p)),
    allocations,
    openingApplied: left,
  };
}

export function checkNumber(value, name, min = 0) {
  const v = Number(value);
  if (!Number.isFinite(v) || v < min || v !== round2(v) || v > 1e10)
    throw Error('Invalid ' + name + '. Use at most two decimals.');
  return v;
}
export function returnLines(bill, notes, request) {
  // Consume earlier credit quantities in invoice order, preserving each original price.
  const prior = new Map();
  for (const note of notes || [])
    if (note.status !== 'VOID' && note.origBillNumber === bill.billNumber)
      for (const item of note.items || []) prior.set(item.productId, (prior.get(item.productId) || 0) + Number(item.qty));
  const remaining = new Map(Object.entries(request));
  const lines = [];
  bill.items.forEach((it, index) => {
    const id = it.productId,
      used = Math.min(it.qty, prior.get(id) || 0);
    prior.set(id, (prior.get(id) || 0) - used);
    const qty = Math.min(it.qty - used, Number(remaining.get(id) || 0));
    if (!qty) return;
    remaining.set(id, remaining.get(id) - qty);
    const taxable = Number(
      it.taxable ?? round2(it.qty * (it.sqftPerSheet || 32) * it.ratePerSqFt * (1 - (it.discountPct || 0) / 100))
    );
    lines.push({
      ...it,
      lineIndex: index,
      qty,
      totalSqFt: round2(qty * (it.sqftPerSheet || 32)),
      taxable: round2(round2((taxable * (used + qty)) / it.qty) - round2((taxable * used) / it.qty)),
    });
  });
  return lines;
}

export function returnStock(item, qty, unitCost) {
  if (!qty) return item;
  const stockQty = round2(Number(item.stockQty || 0) + qty);
  return { ...item, stockQty, avgCost: round2((item.stockQty * item.avgCost + qty * Number(unitCost || 0)) / stockQty) };
}
export function priceJob(data, contractor, outputs, lines) {
  const rates = [];
  const ids = new Set();
  const goods = new Set(outputs.map((o) => o.productId));
  for (const l of lines) {
    const r = data.workRates?.find((row) => row.id === l.id && row.contractorId === contractor.id);
    if (!r || !goods.has(r.productId) || ids.has(r.productId + '|' + r.task.toLowerCase()))
      throw Error('Choose one rate per work step for a received product.');
    ids.add(r.productId + '|' + r.task.toLowerCase());
    const p = data.finishedProducts.find((p) => p.id === r.productId);
    const good = sum(outputs, (o) => (o.productId === p.id ? o.goodQty : 0));
    const qty = ['sheet', 'door', 'piece'].includes(r.unit)
      ? good
      : r.unit === 'sqft'
        ? round2(good * p.sqftPerSheet)
        : r.unit === 'fixed'
          ? 1
          : checkNumber(l.quantity, 'measured units', 0.01);
    rates.push({ ...r, qty, amount: round2(qty * r.rate) });
  }
  for (const id of goods)
    if (!rates.some((r) => r.productId === id)) {
      const qty = sum(outputs, (o) => (o.productId === id ? o.goodQty : 0));
      rates.push({
        productId: id,
        unit: 'piece',
        task: 'Standard',
        rate: contractor.ratePerSheet,
        qty,
        amount: round2(qty * contractor.ratePerSheet),
      });
    }
  return rates;
}

// Older invoices stored the goods subtotal and the two charges separately.
export function invoiceBeforeTax(bill) {
  return round2(
    Number(
      bill.taxBase ??
        Number(bill.subTaxable ?? sum(bill.items || [], (i) => Number(i.taxable || 0))) +
          Number(bill.loadingCharges || 0) +
          Number(bill.freightCharges || 0)
    )
  );
}

// Both dashboards follow the selected invoices, including linked returns.
// The monthly GST register counts each document in its own month.
export function salesBreakdown(bills, creditNotes = []) {
  const active = bills.filter((b) => b.status !== 'VOID');
  const numbers = new Set(active.map((b) => b.billNumber));
  const notes = creditNotes.filter((c) => c.status !== 'VOID' && numbers.has(c.origBillNumber));
  const total = round2(sum(active, invoiceBeforeTax) - sum(notes, (c) => Number(c.subTaxable || 0)));
  const charges = round2(
    sum(active, (b) => Number(b.loadingCharges || 0) + Number(b.freightCharges || 0)) -
      sum(notes, (c) => Number(c.returnedCharges || 0))
  );
  return { total, charges, goods: round2(total - charges) };
}

// A negative supplier balance is money owed to the factory, not a reduction
// of another supplier's debt. Keep the totals separate across counterparties.
export function supplierBalances(suppliers = []) {
  const payable = sum(suppliers, s => Math.max(0, Number(s.payableBalance || 0)));
  const receivable = sum(suppliers, s => Math.max(0, -Number(s.payableBalance || 0)));
  return { payable, receivable, netPayable: round2(payable - receivable) };
}

// Transaction-date view: invoices and credit notes count when each document
// was issued, even when the credit belongs to an earlier sales month.
// salesBreakdown remains the original-invoice cohort view for margin analysis.
export function documentSales(bills = [], creditNotes = [], period = {}) {
  const active = bills.filter(b => b.status !== 'VOID');
  const activeNumbers = new Set(active.map(b => b.billNumber));
  const within = date => date
    ? (!period.fromDate || date >= period.fromDate) && (!period.toDate || date <= period.toDate)
    : !period.fromDate && !period.toDate;
  const issued = active.filter(b => within(b.date));
  const returned = creditNotes.filter((c) => c.status !== 'VOID' && activeNumbers.has(c.origBillNumber) && within(c.date));
  const gross = sum(issued, b => b.grandTotal);
  const credits = sum(returned, c => c.grandTotal);
  const grossBeforeTax = sum(issued, invoiceBeforeTax);
  const creditsBeforeTax = sum(returned, c => Number(c.subTaxable || 0));
  const charges = round2(
    sum(issued, b => Number(b.loadingCharges || 0) + Number(b.freightCharges || 0)) -
    sum(returned, c => Number(c.returnedCharges || 0))
  );
  const netBeforeTax = round2(grossBeforeTax - creditsBeforeTax);
  return {
    gross, credits, net: round2(gross - credits),
    grossBeforeTax, creditsBeforeTax, netBeforeTax,
    charges, goods: round2(netBeforeTax - charges),
  };
}

// The original paid slip stays intact. Each correction settlement contributes
// only its actual cash movement on the settlement date; adjustments are noncash.
export function payrollCorrectionPayments(payouts = []) {
  return payouts.flatMap(p => (p.corrections || []).flatMap(c => {
    const s = c.settlement;
    if (!s || !['PAID', 'RECOVERED'].includes(s.kind) || !Number.isFinite(Number(s.amount)) || Number(s.amount) <= 0) return [];
    return [{ ...s, amount: Number(s.amount), correctionId: c.id, empName: p.empName, shiftDate: c.date }];
  }));
}
