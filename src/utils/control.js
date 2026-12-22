import { dispatchLines } from './dispatch.js';
import { round2, todayISO, fmtINR } from './plywoodMath.js';
import { sum, dueFor, documentSales, supplierBalances, payrollCorrectionPayments } from './finance.js';

export function custody(d) {
  return d.contractJobs.flatMap((j) =>
    j.materials.map((m) => {
      const a = j.rawReturns?.find((x) => x.rawId === m.rawId);
      const held = a ? Number(a.pendingQty || 0) : j.status === 'ISSUED' ? m.qty : 0;
      return {
        job: j.number,
        name: j.contractorName,
        contractorId: j.contractorId,
        rawId: m.rawId,
        material: m.name,
        unit: m.unit,
        issued: m.qty,
        returned: a?.returnedQty || 0,
        waste: a?.wasteQty || 0,
        used: a?.usedQty || 0,
        held,
        value: round2(held * m.unitCost),
      };
    })
  );
}
export function bookRows(d) {
  const ledger = [];
  const post = (date, mode, ref, value) => {
    if (!Number(value)) return;
    const account = /^cash$/i.test(mode) ? 'Cash' : /^(bank|upi|cheque|rtgs|neft|online)/i.test(mode) ? 'Bank' : 'Unclassified';
    ledger.push({ date, mode: mode || 'Unknown', account, ref, value: round2(value) });
  };
  for (const e of d.cashEntries || []) {
    if (e.kind.includes(' to ')) {
      const cash = e.kind === 'Cash to bank' ? -e.amount : e.amount;
      post(e.date, 'Cash', e.note, cash);
      post(e.date, 'Bank', e.note, -cash);
    } else
      post(
        e.date,
        e.kind.endsWith('cash') ? 'Cash' : 'Bank',
        e.kind + ' · ' + e.note,
        e.kind.startsWith('Withdrawal') ? -e.amount : e.amount
      );
  }
  for (const r of d.partyPayments) post(r.date, r.mode, r.partyName + ' · ' + r.note, r.amount);
  for (const r of d.purchaseBills) post(r.date, r.paymentMode, r.grnNumber + ' · ' + r.supplierName, -r.paidAmt);
  for (const r of d.expenses) if (r.status !== 'VOID') post(r.date, r.mode, r.title, -r.amount);
  for (const key of [
    'supplierPayments',
    'customerRefunds',
    'salaryPayouts',
    'advances',
    'contractorPayments',
    'contractorAdvances',
  ])
    for (const r of d[key] || [])
      if (r.type !== 'DEDUCTION')
        post(
          r.date,
          r.mode,
          key +
            ' · ' +
            (r.empName || r.supplierName || d.contractors.find((c) => c.id === r.contractorId)?.name || r.partyName || r.id),
          (key === 'supplierPayments' && r.kind === 'REFUND' ? 1 : -1) * Number(r.netPaid ?? r.amount)
        );
  for (const r of payrollCorrectionPayments(d.salaryPayouts)) {
    post(r.date, r.mode, 'Payroll correction · ' + (r.empName || 'Worker') + ' · ' + r.shiftDate +
      (r.reference ? ' · ' + r.reference : ''), (r.kind === 'RECOVERED' ? 1 : -1) * r.amount);
  }
  return ledger.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}
export function forecast(d, today = todayISO()) {
  const upcoming = (d.cashPlan || []).filter((r) => r.open && (Date.parse(r.date) - Date.parse(today)) / 86400000 <= 7);
  const book = bookRows(d);
  const bank = sum(book, (r) => (r.account === 'Bank' ? r.value : 0)),
    cash = sum(book, (r) => (r.account === 'Cash' ? r.value : 0));
  const commitments = sum(upcoming, (r) => (r.kind === 'Payment' ? r.amount : 0)),
    expected = sum(upcoming, (r) => (r.kind === 'Collection' ? r.amount : 0));
  const known =
    ['Opening bank', 'Opening cash'].every((k) => d.cashEntries?.some((r) => r.kind === k)) &&
    !book.some((r) => r.account === 'Unclassified');
  return { known, cash, bank, commitments, expected, gap: round2(commitments - cash - bank) };
}
export function briefing(d, today = todayISO()) {
  const alerts = [],
    held = custody(d),
    age = (x) => Math.floor((Date.parse(today) - Date.parse(x)) / 86400000);
  const bills = d.bills.filter((b) => b.status !== 'VOID');
  const sales = documentSales(bills, d.creditNotes, { fromDate: today, toDate: today });
  const supplierPosition = supplierBalances(d.suppliers);
  const purchases = sum(d.purchaseBills, (p) => (p.date === today ? p.totalAmt : 0));
  const approved = d.contractJobs.filter((j) => ['APPROVED', 'SETTLED'].includes(j.status));
  const metrics = [
    ['Gross bills today', fmtINR(sales.gross)],
    ['Credits today', fmtINR(sales.credits)],
    ['Net bills today', fmtINR(sales.net)],
    ['Purchased today', fmtINR(purchases)],
    ['With contractors', fmtINR(sum(held, (x) => x.value))],
    ['Supplier payables', fmtINR(supplierPosition.payable)],
    ['Due back from suppliers', fmtINR(supplierPosition.receivable)],
  ];
  if (!d.rawMaterials.length)
    alerts.push(['Set up raw stock', 'Add Fanthi, Core, Face or any purchase item under Raw Stock.', 'production']);
  if (!d.finishedProducts.length)
    alerts.push(['Set up finished products', 'Enter a plywood size or a custom door variant.', 'stock']);
  if (!d.contractors.length)
    alerts.push(['Register your contractor', 'Set the standard rate, then add work-specific rates.', 'contractor']);
  for (const p of d.parties) {
    const open = bills.filter((b) => b.partyId === p.id && dueFor(d, b) > 0);
    const debt = sum(open, (b) => dueFor(d, b));
    if (debt > Number(p.balance))
      alerts.push([
        p.name + ' · reconcile ' + fmtINR(debt - p.balance),
        'Invoice dues exceed party balance. Review previous receipts and returns before collecting.',
        'billing',
      ]);
    const older = open.filter((b) => age(b.date) >= 30);
    if (older.length)
      alerts.push([
        p.name + ' · ' + fmtINR(sum(older, (b) => dueFor(d, b))) + ' open for 30+ days',
        'Review agreed terms and the passbook before following up.',
        'billing',
      ]);
  }
  for (const j of d.contractJobs) {
    if (j.status === 'RECEIVED') {
      const missing = held.filter((r) => r.job === j.number && r.held > 0);
      alerts.push([
        j.number + ' · ' + j.contractorName,
        missing.length
          ? 'Reconcile ' + missing.map((m) => m.held + ' ' + m.unit + ' ' + m.material).join(', ') + ' before approval.'
          : 'Check received goods and approve the job.',
        'contractor',
      ]);
    }
    if (j.status === 'ISSUED' && age(j.date) > 2)
      alerts.push([
        j.number + ' · open ' + age(j.date) + ' days',
        'Verify the material held by ' + j.contractorName + ' and record the output.',
        'contractor',
      ]);
  }
  const view = forecast(d, today);
  if (view.known && view.gap > 0)
    alerts.push([
      'Funding gap · ' + fmtINR(view.gap),
      'Next 7 days including open earlier commitments. Verify ' +
        fmtINR(view.expected) +
        ' expected receipts before promising payment.',
      'accounts',
    ]);
  const pending = bills
    .map((b) => ({ b, units: sum(dispatchLines(b, d.creditNotes), (l) => l.available) }))
    .filter((x) => x.units > 0 && age(x.b.date) >= 1);
  if (pending.length)
    alerts.push([
      pending.length + ' bills to verify · ' + sum(pending, (x) => x.units) + ' pieces',
      'Check unrecorded dispatch against gate slips, starting with ' + pending.at(-1).b.billNumber + '.',
      'dispatch',
    ]);
  const tasks = (d.ceoActions || []).filter((t) => t.status !== 'DONE' && t.dueDate <= today);
  if (tasks.length) alerts.push([tasks.length + ' actions due', tasks[0].title + ' · ' + tasks[0].owner, 'ceo']);
  for (const b of d.productionBatches.filter((b) => b.recipe && age(b.date) < 7)) {
    for (const [kind, usage, rateKey] of [
      ['core', 'coreUsed', 'corePerSheet'],
      ['face', 'faceUsed', 'facePerSheet'],
      ['glue', 'glueUsedKg', 'glueKgPerSheet'],
    ]) {
      const base = b.recipe[rateKey] * (b.aGradeSheets + b.bGradeSheets);
      const m = d.rawMaterials.find((x) => x.id === b[kind + 'Id']);
      if (base > 0 && m && b[usage] > base * 1.05)
        alerts.push([
          b.batchNo + ' · ' + m.name + ' above recipe',
          round2(b[usage] - base) +
            ' ' +
            m.unit +
            ' extra · approx. ' +
            fmtINR((b[usage] - base) * m.avgCost) +
            '. Verify consumption and rejects.',
          'production',
        ]);
    }
  }
  const stock = d.rawMaterials.map((m) => {
    const location = held.filter((r) => r.rawId === m.id);
    const outside = sum(location, (r) => r.held);
    const lots = d.purchaseBills
      .filter((r) => r.rawId === m.id && r.qty > 0 && r.unit === m.unit)
      .sort((a, b) => b.date.localeCompare(a.date));
    const last = lots[0],
      prev = lots
        .slice(1)
        .find(
          (p) =>
            p.purchaseDetails?.grade === last.purchaseDetails?.grade &&
            p.purchaseDetails?.thickness === last.purchaseDetails?.thickness
        );
    if (prev?.rate > 0 && last.rate > prev.rate * 1.1)
      alerts.push([
        m.name + ' · rate up ' + round2(100 * (last.rate / prev.rate - 1)) + '%',
        'Check ' +
          last.grnNumber +
          ' against ' +
          prev.grnNumber +
          ' before reordering. Difference on this volume ' +
          fmtINR((last.rate - prev.rate) * last.qty) +
          '.',
        'production',
      ]);
    const recent = sum(
      approved.filter((j) => age(j.approvedOn) < 30),
      (j) => sum(j.rawReturns, (r) => (r.rawId === m.id ? r.usedQty + r.wasteQty : 0))
    );
    const daily =
      (recent +
        sum(
          d.productionBatches.filter((b) => age(b.date) < 30),
          (b) =>
            (b.coreId === m.id ? b.coreUsed : 0) + (b.faceId === m.id ? b.faceUsed : 0) + (b.glueId === m.id ? b.glueUsedKg : 0)
        )) /
      30;
    const onOrder = sum(
      d.purchaseOrders.filter((o) => !o.closedOn),
      (o) => sum(o.items, (i) => (i.rawId === m.id ? Math.max(0, i.qty - i.receivedQty) : 0))
    );
    if (daily > 0 && m.stockQty / daily < 7)
      alerts.push([
        m.name + ' · ' + round2(m.stockQty / daily) + ' days in store',
        '30-day average recorded use ' +
          round2(daily) +
          ' ' +
          m.unit +
          '/day. Open orders ' +
          onOrder +
          '. Review ' +
          round2(Math.max(0, daily * 7 - m.stockQty - onOrder - outside)) +
          ' more units for a week.',
        'production',
      ]);
    else if (m.stockQty <= m.minQty)
      alerts.push([
        m.name + ' · low godown stock',
        m.stockQty + ' ' + m.unit + ' in store, ' + outside + ' with contractors. Review open POs.',
        'production',
      ]);
    return [
      m.name,
      m.unit,
      m.stockQty,
      outside,
      round2(m.stockQty + outside),
      round2(m.stockQty * m.avgCost + sum(location, (r) => r.value)),
    ];
  });
  for (const p of d.finishedProducts) {
    if (!p.sheetStock && p.minStock > 0)
      alerts.push([p.name + ' · out of stock', 'Compare current orders with the press plan.', 'stock']);
    if (!p.sheetStock) continue;
    let sold = 0,
      last = Infinity;
    for (const b of bills) {
      const count = sum(b.items, (i) => (i.productId === p.id ? i.qty : 0));
      if (count) {
        last = Math.min(age(b.date), last);
        if (age(b.date) < 30) sold += count;
      }
    }
    if (sold > 0 && (p.sheetStock * 30) / sold < 7)
      alerts.push([
        p.name + ' · ' + round2((p.sheetStock * 30) / sold) + ' days of cover',
        'Based on ' + sold + ' pieces billed over 30 days. Confirm orders before scheduling.',
        'production',
      ]);
    if (last >= 60 && Number.isFinite(last))
      alerts.push([
        p.name + ' · no bill for ' + last + ' days',
        'Review ' +
          p.sheetStock +
          ' pieces before producing more. Estimated cost ' +
          fmtINR(p.sheetStock * p.sqftPerSheet * p.prodCostPerSqFt) +
          '.',
        'stock',
      ]);
    if (p.ratePerSqFt < p.prodCostPerSqFt)
      alerts.push([
        p.name + ' · rate below production cost',
        'Review selling rate. Estimated gap ' + fmtINR((p.prodCostPerSqFt - p.ratePerSqFt) * p.sqftPerSheet) + ' per piece.',
        'stock',
      ]);
  }
  const team = d.contractors.map((c) => {
    const output = approved.filter((j) => j.contractorId === c.id),
      units = output.flatMap((j) => j.outputs);
    const good = sum(units, (r) => r.goodQty),
      bad = sum(units, (r) => r.rejectedQty);
    const pct = round2((bad * 100) / (good + bad || 1));
    if (pct > 5)
      alerts.push([
        c.name + ' · ' + pct + '% rejected',
        'Inspect ' + bad + ' rejected pieces across approved jobs. Compare similar products before assigning more work.',
        'contractor',
      ]);
    return [
      c.name,
      good,
      bad,
      pct,
      sum(output, (r) => r.charge),
      sum(held, (x) => (x.contractorId === c.id ? x.value : 0)),
      round2(c.balance - sum(d.contractorAdvances, (a) => (a.contractorId === c.id ? a.amount : 0))),
    ];
  });
  return { alerts, metrics, stock, team };
}
