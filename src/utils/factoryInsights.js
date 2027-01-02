import { salesBreakdown, documentSales, supplierBalances, payrollCorrectionPayments } from './finance.js';
import { contractorSettlement } from './handover.js';
import { dispatchLines } from './dispatch.js';
import { round2, todayISO } from './plywoodMath.js';

const daysSince = (date, asOf) =>
  Math.max(0, Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000));
const addDaysISO = (date, delta) => {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms)) return todayISO();
  return new Date(ms + delta * 86400000).toISOString().slice(0, 10);
};

export function analyzeFactory(data, asOf = todayISO(), period = {}) {
  const findings = [];
  const add = (severity, area, title, evidence, action, ref) => findings.push({ severity, area, title, evidence, action, ref });
  const inPeriod = (dateStr) => {
    if (!dateStr) return true;
    if (period?.fromDate && dateStr < period.fromDate) return false;
    if (period?.toDate && dateStr > period.toDate) return false;
    return true;
  };
  const activeBills = (data.bills || []).filter((bill) => bill.status !== 'VOID' && inPeriod(bill.date));
  const products = new Map((data.finishedProducts || []).map((item) => [item.id, item]));
  const partiesById = new Map((data.parties || []).map((item) => [item.id, item]));
  const jobsById = new Map((data.contractJobs || []).map(j=>[j.id,j]));
  const notesByBill = new Map();
  for(const note of data.creditNotes || []) {
    if(!notesByBill.has(note.origBillNumber)) notesByBill.set(note.origBillNumber,[]);
    notesByBill.get(note.origBillNumber).push(note);
  }
  const dispositionByJob = new Map();
  for(const item of data.qualityDispositions || []) {
    if(!dispositionByJob.has(item.jobId)) dispositionByJob.set(item.jobId,new Map());
    const byProduct=dispositionByJob.get(item.jobId);
    byProduct.set(item.productId,(byProduct.get(item.productId)||0)+Number(item.qty||0));
  }

  for (const material of data.rawMaterials || []) {
    if (Number(material.stockQty || 0) <= Number(material.minQty || 0)) {
      add(
        'High',
        'Stock',
        `${material.name} is at reorder level`,
        `${material.stockQty} ${material.unit} on hand; minimum ${material.minQty}.`,
        'Check open purchase orders and order enough to cover the next production run.',
        [material.code || material.materialCode, material.name, material.unit].filter(Boolean).join(' · ')
      );
    }
  }
  for (const product of data.finishedProducts || []) {
    if (Number(product.sheetStock || 0) <= Number(product.minStock || 0)) {
      add(
        'Medium',
        'Stock',
        `${product.name} (${product.thickness}) is low`,
        `${product.sheetStock} sheets on hand; minimum ${product.minStock}.`,
        'Check pending orders and schedule production before promising new delivery dates.',
        [product.skuCode, product.name].filter(Boolean).join(' · ')
      );
    }
  }
  const purchasesByMaterial = new Map();
  for (const bill of data.purchaseBills || []) {
    // Compare only matching material + unit + grade + thickness so unlike specs never raise false alarms.
    const specKey = [
      bill.rawId || '',
      String(bill.unit || '')
        .trim()
        .toLowerCase(),
      String(bill.purchaseDetails?.grade || '')
        .trim()
        .toLowerCase(),
      String(bill.purchaseDetails?.thickness || '')
        .trim()
        .toLowerCase(),
    ].join('|');
    if (!purchasesByMaterial.has(specKey)) purchasesByMaterial.set(specKey, []);
    purchasesByMaterial.get(specKey).push(bill);
  }
  for (const history of purchasesByMaterial.values()) {
    history.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));
    if (history.length < 2) continue;
    const [latest, previous] = history;
    const currentRate = Number(latest.rate || 0) + Number(latest.freight || 0) / Math.max(1, Number(latest.qty || 0));
    const oldRate = Number(previous.rate || 0) + Number(previous.freight || 0) / Math.max(1, Number(previous.qty || 0));
    if (oldRate > 0 && currentRate > oldRate * 1.05) {
      add(
        'Medium',
        'Purchase',
        `${latest.rawName} effective purchase rate rose`,
        `${previous.grnNumber}: ₹${round2(oldRate)} per ${latest.unit}; ${latest.grnNumber}: ₹${round2(currentRate)} including freight (${round2((currentRate / oldRate - 1) * 100)}% higher).`,
        'Compare supplier quotes and freight before the next purchase order.',
        latest.grnNumber
      );
    }
  }
  const poVariances = [];
  const loadIssues = new Map();
  for (const bill of (data.purchaseBills || []).filter((b) => inPeriod(b.date))) {
    const pv = bill.poVariance;
    const carrier = [bill.broughtBy, bill.vehicleNo].filter(Boolean).join(' / ') || bill.supplierName || 'Unknown';
    if (pv && (Math.abs(Number(pv.rateDiff || 0)) > 0.01 || Number(pv.pendingAfter || 0) > 0)) {
      poVariances.push({
        grnNumber: bill.grnNumber,
        orderNumber: bill.orderNumber,
        supplierName: bill.supplierName,
        rawName: bill.rawName,
        unit: bill.unit,
        date: bill.date,
        broughtBy: bill.broughtBy || '',
        vehicleNo: bill.vehicleNo || '',
        orderedRate: pv.orderedRate,
        actualRate: pv.actualRate,
        rateDiff: pv.rateDiff,
        valueDiff: pv.valueDiff,
        pendingAfter: pv.pendingAfter,
        rejectedQty: Number(bill.rejectedQty || 0),
      });
      if (Number(pv.rateDiff || 0) > 0.01) {
        add(
          Math.abs(Number(pv.valueDiff || 0)) >= 1000 ? 'High' : 'Medium',
          'Purchase',
          `${bill.grnNumber}: Bill rate higher than PO (${bill.orderNumber})`,
          `${bill.supplierName} billed ₹${pv.actualRate}/${bill.unit} vs PO ₹${pv.orderedRate} (+₹${pv.valueDiff})${bill.broughtBy ? ` · Brought by ${bill.broughtBy}` : ''}${bill.vehicleNo ? ` (${bill.vehicleNo})` : ''}.`,
          'Verify bill against approved PO before clearing supplier balance.',
          bill.grnNumber
        );
      }
      if (Number(pv.pendingAfter || 0) > 0) {
        add(
          'Medium',
          'Purchase',
          `${bill.grnNumber}: Short delivery vs PO (${bill.orderNumber})`,
          `${pv.pendingAfter} ${bill.unit} of ${bill.rawName} still pending from ${bill.supplierName}.`,
          'Follow up with supplier or close the PO if remaining qty is cancelled.',
          bill.orderNumber || bill.grnNumber
        );
      }
    }
    if (Number(bill.rejectedQty || 0) > 0) {
      const rec = loadIssues.get(carrier) || { carrier, count: 0, rejected: 0 };
      rec.count += 1;
      rec.rejected += Number(bill.rejectedQty || 0);
      loadIssues.set(carrier, rec);
    }
  }
  for (const issue of loadIssues.values()) {
    if (issue.count >= 2) {
      add(
        'Medium',
        'Purchase',
        `Repeat rejections on loads from ${issue.carrier}`,
        `${issue.count} purchase loads had rejected material (${round2(issue.rejected)} units total).`,
        'Check material quality at loading point before dispatch.',
        issue.carrier
      );
    }
  }
  for (const lot of (data.purchaseBills || []).filter((b) => b.drying && inPeriod(b.drying.date))) {
    const baseQty = Number(lot.drying.dryQty || 0) + Number(lot.drying.lossQty || 0);
    const lossPct = baseQty > 0 ? round2((Number(lot.drying.lossQty || 0) / baseQty) * 100) : 0;
    if (lossPct > 8) {
      add(
        lossPct > 15 ? 'High' : 'Medium',
        'Material',
        `${lot.grnNumber} drying loss is high (${lossPct}%)`,
        `Dry ${lot.drying.dryQty} ${lot.unit}, lost ${lot.drying.lossQty} ${lot.unit}${lot.drying.lossCost != null ? ` (₹${round2(lot.drying.lossCost)} value)` : ''}.`,
        'Check moisture at purchase time and floor drying handling.',
        lot.grnNumber
      );
    }
  }
  for (const order of data.salesOrders || []) {
    if (order.status === 'OPEN' && order.deliveryDate < asOf) {
      add(
        'High',
        'Sales',
        `${order.orderNumber} missed its promised date`,
        `${order.partyName} order was due ${order.deliveryDate} and is still open.`,
        'Confirm stock and a revised delivery plan with the customer.',
        order.orderNumber
      );
    }
  }

  for (const job of data.contractJobs || []) {
    if (job.status === 'ISSUED' && daysSince(job.date, asOf) >= 2) {
      const issuedVal = round2((job.materials || []).reduce((s, m) => s + Number(m.qty || 0) * Number(m.unitCost || 0), 0));
      add(
        daysSince(job.date, asOf) >= 3 ? 'High' : 'Medium',
        'Contractor',
        `${job.number} is awaiting receipt`,
        `${job.contractorName} has held ₹${issuedVal} of raw material for ${daysSince(job.date, asOf)} days with no ready goods.`,
        'Follow up for ready output, rejects, waste, and unused material balance.',
        job.number
      );
    }
    if (job.status === 'RECEIVED') {
      add(
        'Medium',
        'Quality',
        `${job.number} awaits inspection approval`,
        `${job.outputs.reduce((sum, item) => sum + item.goodQty, 0)} accepted and ${job.outputs.reduce((sum, item) => sum + item.rejectedQty, 0)} rejected sheets reported.`,
        'Inspect the goods before moving accepted sheets into saleable stock.',
        job.number
      );
    }
    const output = (job.outputs || []).reduce((sum, item) => sum + Number(item.goodQty || 0) + Number(item.rejectedQty || 0), 0);
    const rejected = (job.outputs || []).reduce((sum, item) => sum + Number(item.rejectedQty || 0), 0);
    if (output >= 10 && rejected / output > 0.03) {
      add(
        'Medium',
        'Quality',
        `${job.number} has elevated rejection`,
        `${rejected} of ${output} reported sheets rejected (${round2((rejected / output) * 100)}%).`,
        'Review the rejected sizes and reason with the contractor before the next issue.',
        job.number
      );
    }
    for (const account of job.rawReturns || []) {
      const issued = job.materials.find((item) => item.rawId === account.rawId);
      if (issued && account.wasteQty / issued.qty > 0.05) {
        add(
          'Medium',
          'Material',
          `${job.number} has high ${issued.name} waste`,
          `${account.wasteQty} of ${issued.qty} ${issued.unit} wasted (${round2((account.wasteQty / issued.qty) * 100)}%).`,
          'Check cutting, handling and the contractor material reconciliation.',
          job.number
        );
      }
    }
    const due = contractorSettlement(data, job).payable;
    if (job.status === 'APPROVED' && due > 0) {
      add(
        'Medium',
        'Payments',
        `${job.number} has contractor dues`,
        `Approved charge ₹${round2(job.charge)}; paid ₹${round2(job.paidAmount)}; due ₹${due}.`,
        'Verify the approved work and schedule the remaining payment.',
        job.number
      );
    }
    if (['APPROVED', 'SETTLED'].includes(job.status))
      for (const output of job.outputs || []) {
        const classified = dispositionByJob.get(job.id)?.get(output.productId) || 0;
        if (Number(output.rejectedQty || 0) > classified) {
          add(
            'Medium',
            'Quality',
            `${job.number} has unclassified rejected goods`,
            `${output.rejectedQty - classified} rejected ${output.name} (${output.sizeId}) sheets have no scrap or rework decision.`,
            'Record a quality decision in the contractor register.',
            job.number
          );
        }
      }
  }
  for (const record of data.qualityDispositions || []) {
    const jobRef = jobsById.get(record.jobId)?.number || 'unlinked job';
    if (record.status === 'OPEN' && daysSince(record.date, asOf) >= 3) {
      add(
        'Medium',
        'Quality',
        `Rework for ${jobRef} is still open`,
        `${record.qty} rejected sheets have awaited rework for ${daysSince(record.date, asOf)} days.`,
        'Inspect the reworked goods and close with recovered and scrapped quantities.',
        jobRef
      );
    }
  }

  let salesExTax = 0;
  let estimatedCost = 0;
  let costCoverage = 0;
  const productSales = new Map();
  const customerSales = new Map();
  for (const bill of activeBills) {
    const credited = notesByBill.get(bill.billNumber) || [];
    const creditsByProduct = new Map();
    for (const note of credited)
      for (const item of note.items || []) {
        creditsByProduct.set(item.productId, (creditsByProduct.get(item.productId) || 0) + Number(item.qty || 0));
      }
    const cKey = bill.partyId || bill.partyName || 'Unknown';
    const cParty = partiesById.get(bill.partyId);
    const cust = customerSales.get(cKey) || {
      partyId: bill.partyId || cKey,
      name: bill.partyName || cParty?.name || 'Customer',
      city: bill.partyCity || cParty?.city || '',
      bills: 0,
      qty: 0,
      revenue: 0,
      estimatedCost: 0,
      costCoverage: 0,
      balance: Number(cParty?.balance || 0),
    };
    cust.bills += 1;

    for (const item of bill.items || []) {
      const qty = Math.max(0, Number(item.qty || 0) - Math.min(Number(item.qty || 0), creditsByProduct.get(item.productId) || 0));
      creditsByProduct.set(item.productId, Math.max(0, (creditsByProduct.get(item.productId) || 0) - Number(item.qty || 0)));
      const revenue = Number(item.qty || 0) ? (Number(item.taxable || 0) * qty) / Number(item.qty) : 0;
      salesExTax += revenue;
      cust.qty += qty;
      cust.revenue += revenue;
      const product = products.get(item.productId);
      const cost = product
        ? qty *
          Number(item.sqftPerSheet || product.sqftPerSheet || 32) *
          Number(item.unitCostAtSale ?? product.prodCostPerSqFt ?? 0)
        : 0;
      if (product && Number(item.unitCostAtSale ?? product.prodCostPerSqFt ?? 0) > 0) {
        estimatedCost += cost;
        costCoverage += revenue;
        cust.estimatedCost += cost;
        cust.costCoverage += revenue;
      }
      const entry = productSales.get(item.productId) || {
        productId: item.productId,
        name: product?.name || item.name,
        size: product?.sizeId || item.sizeId,
        qty: 0,
        revenue: 0,
        estimatedCost: 0,
      };
      entry.qty += qty;
      entry.revenue += revenue;
      entry.estimatedCost += cost;
      productSales.set(item.productId, entry);
    }
    customerSales.set(cKey, cust);
    const due = Math.max(
      0,
      Number(bill.grandTotal || 0) -
        Number(bill.paidAmount || 0) -
        credited.reduce((sum, item) => sum + Number(item.grandTotal || 0), 0)
    );
    if (due > 0 && daysSince(bill.date, asOf) >= 14) {
      add(
        'High',
        'Sales',
        `${bill.billNumber} is overdue`,
        `${bill.partyName} owes ₹${round2(due)} on a bill ${daysSince(bill.date, asOf)} days old.`,
        'Review the party ledger and contact the customer for collection.',
        bill.billNumber
      );
    }
    for (const shipment of bill.shipments || []) {
      if (shipment.status === 'DISPATCHED' && daysSince(shipment.date, asOf) >= 3) {
        add(
          'High',
          'Delivery',
          `${shipment.number} has no delivery confirmation`,
          `${shipment.vehicleNo} left ${daysSince(shipment.date, asOf)} days ago for ${bill.partyName}.`,
          'Contact the transporter and record recipient and proof of delivery.',
          shipment.number
        );
      }
    }
    const undelivered = dispatchLines(bill, data.creditNotes).reduce((sum, line) => sum + line.available, 0);
    if (undelivered > 0 && daysSince(bill.date, asOf) >= 3) {
      add(
        'Medium',
        'Delivery',
        `${bill.billNumber} has billed goods awaiting dispatch`,
        `${undelivered} sheets remain on this bill after returns and dispatches.`,
        'Plan the remaining load or review the invoice with sales.',
        bill.billNumber
      );
    }
  }

  const customersRanked = [...customerSales.values()]
    .map((entry) => {
      const hasCost = entry.costCoverage > 0;
      const profit = hasCost ? round2(entry.costCoverage - entry.estimatedCost) : null;
      const marginPct =
        hasCost && entry.costCoverage > 0
          ? round2(((entry.costCoverage - entry.estimatedCost) / entry.costCoverage) * 100)
          : null;
      return {
        ...entry,
        revenue: round2(entry.revenue),
        estimatedCost: round2(entry.estimatedCost),
        estimatedProfit: profit,
        marginPct,
      };
    })
    .sort((a, b) => (b.revenue || 0) - (a.revenue || 0));

  const prodBatches = (data.productionBatches || []).filter((b) => inPeriod(b.date));
  let acceptedTotal = prodBatches.reduce(
    (s, b) => s + Number(b.aGradeSheets || 0) + (b.bGradeProductId ? Number(b.bGradeSheets || 0) : 0),
    0
  );
  let rejectedTotal = prodBatches.reduce((s, b) => s + Number(b.scrapSheets || 0), 0);
  for (const job of (data.contractJobs || []).filter(
    (j) => ['APPROVED', 'SETTLED'].includes(j.status) && inPeriod(j.approvedOn || j.receivedOn || j.date)
  )) {
    for (const o of job.outputs || []) {
      acceptedTotal += Number(o.goodQty || 0);
      rejectedTotal += Number(o.rejectedQty || 0);
    }
  }
  const totalManufactured = acceptedTotal + rejectedTotal;
  const yieldPct = totalManufactured > 0 ? round2((acceptedTotal / totalManufactured) * 100) : 100;
  const rejectionPct = totalManufactured > 0 ? round2((rejectedTotal / totalManufactured) * 100) : 0;

  const correctionsPaid = payrollCorrectionPayments(data.salaryPayouts).filter(r => inPeriod(r.date));
  const cashIn = round2(
    correctionsPaid.filter(r => r.kind === 'RECOVERED').reduce((s, r) => s + r.amount, 0) +
    (data.supplierPayments || []).filter((p) => p.kind === 'REFUND' && inPeriod(p.date)).reduce((s, p) => s + p.amount, 0) +
      (data.partyPayments || []).filter((p) => inPeriod(p.date)).reduce((s, p) => s + Number(p.amount || 0), 0)
  );
  const periodExpenses = round2(
    (data.expenses || [])
      .filter((item) => item.status !== 'VOID' && inPeriod(item.date))
      .reduce((s, item) => s + Number(item.amount || 0), 0)
  );
  const cashOut = round2(
    periodExpenses +
      correctionsPaid.filter(r => r.kind === 'PAID').reduce((s, r) => s + r.amount, 0) +
      ['advances', 'customerRefunds', 'contractorAdvances'].reduce(
        (n, key) =>
          n +
          (data[key] || [])
            .filter((r) => r.type !== 'DEDUCTION' && inPeriod(r.date))
            .reduce((v, r) => v + Number(r.amount || 0), 0),
        0
      ) +
      (data.purchaseBills || []).filter((p) => inPeriod(p.date)).reduce((s, p) => s + Number(p.paidAmt || 0), 0) +
      (data.supplierPayments || [])
        .filter((p) => p.kind !== 'REFUND' && inPeriod(p.date))
        .reduce((s, p) => s + Number(p.amount || 0), 0) +
      (data.contractorPayments || []).filter((p) => inPeriod(p.date)).reduce((s, p) => s + Number(p.amount || 0), 0) +
      (data.salaryPayouts || []).filter((p) => inPeriod(p.date)).reduce((s, p) => s + Number(p.netPaid || 0), 0)
  );

  const productsRanked = [...productSales.values()]
    .map((entry) => ({
      ...entry,
      revenue: round2(entry.revenue),
      estimatedCost: round2(entry.estimatedCost),
      estimatedMargin: products.get(entry.productId)?.prodCostPerSqFt > 0 ? round2(entry.revenue - entry.estimatedCost) : null,
      marginPct:
        products.get(entry.productId)?.prodCostPerSqFt > 0 && entry.revenue
          ? round2(((entry.revenue - entry.estimatedCost) / entry.revenue) * 100)
          : null,
    }))
    .sort((a, b) => (a.marginPct ?? Infinity) - (b.marginPct ?? Infinity));
  for (const entry of productsRanked) {
    const product = products.get(entry.productId);
    if (product?.prodCostPerSqFt > 0 && entry.qty > 0 && entry.marginPct < 10) {
      add(
        entry.marginPct < 0 ? 'High' : 'Medium',
        'Margin',
        `${entry.name} (${entry.size}) has a thin estimated margin`,
        `${entry.qty} sheets; ex-tax sales ₹${entry.revenue}; estimated current-cost margin ${entry.marginPct}%.`,
        'Check historical production cost, discounts, freight and the selling rate before the next quote.',
        [product.skuCode, entry.name].filter(Boolean).join(' · ')
      );
    }
  }

  findings.sort((a, b) => ({ High: 0, Medium: 1, Low: 2 })[a.severity] - { High: 0, Medium: 1, Low: 2 }[b.severity]);
  const supplierPosition = supplierBalances(data.suppliers);
  const dryLots = (data.purchaseBills || []).filter(l => l.drying && inPeriod(l.drying.date));
  // Inventory loss is not another cash expense; older records have no reliable
  // snapshot of the cost on the drying date, so don't estimate it retroactively.
  const dryingLossValue = round2(dryLots.reduce((s, l) => s + Number(l.drying.lossCost || 0), 0));
  const dryingLossUnknown = dryLots.filter(l => Number(l.drying.lossQty || 0) > 0 && l.drying.lossCost == null).length;

  // Expense spikes (current month vs previous month)
  const monthKey = String(asOf || todayISO()).slice(0, 7);
  const [yr, mo] = monthKey.split('-').map(Number);
  const prevMonthKey = mo === 1 ? `${yr - 1}-12` : `${yr}-${String(mo - 1).padStart(2, '0')}`;
  const expByCatCur = new Map();
  const expByCatPrev = new Map();
  for (const exp of (data.expenses || []).filter((e) => e.status !== 'VOID')) {
    const m = String(exp.date || '').slice(0, 7);
    const cat = exp.category || 'General';
    if (m === monthKey) expByCatCur.set(cat, (expByCatCur.get(cat) || 0) + Number(exp.amount || 0));
    if (m === prevMonthKey) expByCatPrev.set(cat, (expByCatPrev.get(cat) || 0) + Number(exp.amount || 0));
  }
  const expenseSpikes = [];
  for (const [cat, curAmt] of expByCatCur.entries()) {
    const prevAmt = expByCatPrev.get(cat) || 0;
    if (prevAmt > 0 && curAmt > prevAmt * 1.25 && curAmt - prevAmt >= 500) {
      const pct = round2(((curAmt - prevAmt) / prevAmt) * 100);
      expenseSpikes.push({ category: cat, current: round2(curAmt), previous: round2(prevAmt), pct });
      add(
        pct >= 50 ? 'High' : 'Medium',
        'Expenses',
        `${cat} spend jumped ${pct}% vs last month`,
        `₹${round2(curAmt)} this month vs ₹${round2(prevAmt)} last month.`,
        'Review vouchers in Expenses to stop unnecessary leaks.',
        cat
      );
    }
  }

  // Own factory employee staffing check (never contractor labour)
  const ownEmployees = (data.employees || []).filter((e) => !e.inContract);
  const activeWages = round2(
    (data.salaryPayouts || []).filter((p) => inPeriod(p.date)).reduce((s, p) => s + Number(p.netPaid || 0), 0)
  );
  const dryingHours = round2(dryLots.reduce((s, l) => s + Number(l.drying?.workerHours || 0), 0));
  const openOrdersQty = (data.salesOrders || [])
    .filter((o) => o.status === 'OPEN')
    .reduce((s, o) => s + (o.items || []).reduce((a, i) => a + Number(i.qty || 0), 0), 0);
  const activeStaffCount = ownEmployees.length;
  const staffingVerdict =
    activeStaffCount === 0
      ? 'No own staff added yet'
      : activeWages > 0 && dryingHours === 0 && acceptedTotal === 0 && openOrdersQty === 0
        ? 'Check workload — wages paid with no logged drying/output'
        : openOrdersQty > 0 && activeStaffCount <= 2
          ? 'Possible understaffing vs open orders'
          : 'Balanced';

  // Party touch / follow-up segmentation
  const lastBillByParty = new Map();
  const billCountByParty = new Map();
  for (const b of (data.bills || []).filter((x) => x.status !== 'VOID')) {
    if (!b.partyId) continue;
    billCountByParty.set(b.partyId, (billCountByParty.get(b.partyId) || 0) + 1);
    const prev = lastBillByParty.get(b.partyId);
    if (!prev || b.date > prev) lastBillByParty.set(b.partyId, b.date);
  }
  const partySegments = { regular: [], newParties: [], inactive: [], overdue: [] };
  for (const p of data.parties || []) {
    const cnt = billCountByParty.get(p.id) || 0;
    const last = lastBillByParty.get(p.id);
    if (Number(p.balance || 0) > 0 && (!last || daysSince(last, asOf) >= 14)) partySegments.overdue.push(p);
    if (cnt >= 2 && last && daysSince(last, asOf) <= 30) partySegments.regular.push(p);
    else if (cnt <= 1) partySegments.newParties.push(p);
    else if (last && daysSince(last, asOf) > 30) partySegments.inactive.push({ ...p, lastBillDate: last, idleDays: daysSince(last, asOf) });
  }

  // Contractor accountability + Press Usage scale intelligence (reads pressUsageRounds & legacy pressRuns)
  const contractorMap = new Map();
  let totalPressRounds = 0;
  let totalPressMinutes = 0;
  let pressJobsGoodQty = 0;
  let doorGoodQty = 0;
  let plyGoodQty = 0;

  for (const job of (data.contractJobs || []).filter((j) => inPeriod(j.date))) {
    const rec = contractorMap.get(job.contractorId) || {
      contractorId: job.contractorId,
      name: job.contractorName,
      jobs: 0,
      issuedJobs: 0,
      issuedValue: 0,
      goodQty: 0,
      rejectedQty: 0,
      wasteValue: 0,
      charge: 0,
      pressRounds: 0,
      pressMinutes: 0,
      pressGoodQty: 0,
    };
    rec.jobs += 1;
    if (job.status === 'ISSUED') rec.issuedJobs += 1;
    rec.issuedValue += (job.materials || []).reduce((s, m) => s + Number(m.qty || 0) * Number(m.unitCost || 0), 0);
    const jobGood = (job.outputs || []).reduce((s, o) => s + Number(o.goodQty || 0), 0);
    rec.goodQty += jobGood;
    rec.rejectedQty += (job.outputs || []).reduce((s, o) => s + Number(o.rejectedQty || 0), 0);
    for (const o of job.outputs || []) {
      const p = products.get(o.productId);
      const isDoor = /DOOR/i.test(String(p?.category || p?.grade || o.name || ''));
      if (isDoor) doorGoodQty += Number(o.goodQty || 0);
      else plyGoodQty += Number(o.goodQty || 0);
    }
    rec.wasteValue += (job.rawReturns || []).reduce(
      (s, r) => s + Number(r.wasteQty || 0) * Number((job.materials || []).find((m) => m.rawId === r.rawId)?.unitCost || 0),
      0
    );
    rec.charge += Number(job.charge || 0);

    const rounds = Array.isArray(job.pressUsageRounds) ? job.pressUsageRounds : [];
    const jobRounds = rounds.length;
    const jobMinutes = rounds.reduce((s, r) => s + Number(r.durationMinutes || 0), 0);
    if (jobRounds > 0) {
      rec.pressRounds += jobRounds;
      rec.pressMinutes += jobMinutes;
      rec.pressGoodQty += jobGood;
      totalPressRounds += jobRounds;
      totalPressMinutes += jobMinutes;
      pressJobsGoodQty += jobGood;
    }
    contractorMap.set(job.contractorId, rec);
  }
  const contractors = [...contractorMap.values()].map((c) => {
    const out = c.goodQty + c.rejectedQty;
    const wastePct = c.issuedValue > 0 ? round2((c.wasteValue / c.issuedValue) * 100) : 0;
    if (wastePct >= 5 && c.wasteValue >= 500) {
      add(
        'High',
        'Contractor',
        `${c.name} raw material waste is ${wastePct}%`,
        `Waste ₹${round2(c.wasteValue)} out of ₹${round2(c.issuedValue)} issued.`,
        'Verify raw usage and return counts on next receipt before approving.',
        c.name
      );
    }
    return {
      ...c,
      issuedValue: round2(c.issuedValue),
      wasteValue: round2(c.wasteValue),
      wastePct,
      charge: round2(c.charge),
      pressMinutes: round2(c.pressMinutes),
      rejectPct: out > 0 ? round2((c.rejectedQty / out) * 100) : 0,
      costPerSheet: c.goodQty > 0 ? round2(c.charge / c.goodQty) : null,
      avgSheetsPerRound: c.pressRounds > 0 ? round2(c.pressGoodQty / c.pressRounds) : null,
    };
  });

  // Press scale & production speed intelligence (derived from contractor pressUsageRounds)
  const pressScale = {
    rounds: totalPressRounds,
    totalMinutes: round2(totalPressMinutes),
    totalHours: round2(totalPressMinutes / 60),
    doorGoodQty,
    plyGoodQty,
    avgMinutesPerRound: totalPressRounds > 0 ? round2(totalPressMinutes / totalPressRounds) : null,
    avgSheetsPerRound: totalPressRounds > 0 ? round2(pressJobsGoodQty / totalPressRounds) : null,
    avgSheetsPerHour: totalPressMinutes > 0 ? round2((pressJobsGoodQty * 60) / totalPressMinutes) : null,
  };

  // Door vs Ply product mix profitability (costCoveredRevenue prevents uncosted SKUs from inflating margin %)
  const productMix = {
    door: { label: 'Flush Doors', qty: 0, revenue: 0, costCoveredRevenue: 0, estimatedCost: 0, hasUncostedSkus: false, estimatedMargin: null, marginPct: null },
    ply: { label: 'Plywood / Board', qty: 0, revenue: 0, costCoveredRevenue: 0, estimatedCost: 0, hasUncostedSkus: false, estimatedMargin: null, marginPct: null },
  };
  let doorCostQty = 0;
  let plyCostQty = 0;
  for (const p of productsRanked) {
    const prod = products.get(p.productId);
    const isDoor = /DOOR/i.test(String(prod?.category || prod?.grade || p.name || ''));
    const b = isDoor ? productMix.door : productMix.ply;
    b.qty += Number(p.qty || 0);
    b.revenue += Number(p.revenue || 0);
    if (p.estimatedMargin !== null) {
      b.costCoveredRevenue += Number(p.revenue || 0);
      b.estimatedCost += Number(p.estimatedCost || 0);
      if (isDoor) doorCostQty += p.qty;
      else plyCostQty += p.qty;
    } else if (Number(p.qty || 0) > 0) {
      b.hasUncostedSkus = true;
    }
  }
  for (const [k, b] of Object.entries(productMix)) {
    b.revenue = round2(b.revenue);
    b.costCoveredRevenue = round2(b.costCoveredRevenue);
    b.estimatedCost = round2(b.estimatedCost);
    const hasCost = k === 'door' ? doorCostQty > 0 : plyCostQty > 0;
    b.estimatedMargin = hasCost ? round2(b.costCoveredRevenue - b.estimatedCost) : null;
    b.marginPct = hasCost && b.costCoveredRevenue > 0 ? round2(((b.costCoveredRevenue - b.estimatedCost) / b.costCoveredRevenue) * 100) : null;
  }

  // Raw Material burn rate & Days-Left stock radar (tailored for <10 raw items: CFT, Ghan Foot, Sq.Ft, KG, Ltr)
  const rawUse30 = new Map();
  const rawIssuedAll = new Map();
  const rawWasteAll = new Map();
  const effectiveAsOf = asOf || todayISO();
  const cutoff30 = addDaysISO(effectiveAsOf, -30);
  for (const job of data.contractJobs || []) {
    const in30 = !job.date || (job.date >= cutoff30 && job.date <= effectiveAsOf);
    for (const m of job.materials || []) {
      rawIssuedAll.set(m.rawId, (rawIssuedAll.get(m.rawId) || 0) + Number(m.qty || 0));
    }
    for (const r of job.rawReturns || []) {
      const usedVal = Number(r.usedQty || 0);
      const wasteVal = Number(r.wasteQty || 0);
      rawWasteAll.set(r.rawId, (rawWasteAll.get(r.rawId) || 0) + wasteVal);
      if (in30) rawUse30.set(r.rawId, (rawUse30.get(r.rawId) || 0) + usedVal + wasteVal);
    }
  }
  const rawBurn = (data.rawMaterials || []).map((rm) => {
    const stockQty = round2(Number(rm.stockQty || 0));
    const used30d = round2(rawUse30.get(rm.id) || 0);
    const totalIssued = round2(rawIssuedAll.get(rm.id) || 0);
    const totalWaste = round2(rawWasteAll.get(rm.id) || 0);
    const rawDailyUsed = used30d > 0 ? used30d / 30 : 0;
    const avgDailyUsed = rawDailyUsed > 0 ? (rawDailyUsed < 1 ? Math.round(rawDailyUsed * 1000) / 1000 : round2(rawDailyUsed)) : 0;
    const daysLeft = rawDailyUsed > 0 ? Math.floor(stockQty / rawDailyUsed) : null;
    const wastePct = totalIssued > 0 ? round2((totalWaste / totalIssued) * 100) : 0;
    const minQty = Number(rm.minQty || 0);
    const status =
      stockQty <= 0 || (daysLeft !== null && daysLeft <= 7) || (minQty > 0 && stockQty <= minQty)
        ? 'CRITICAL'
        : daysLeft !== null && daysLeft <= 14
          ? 'LOW'
          : avgDailyUsed > 0
            ? 'OK'
            : 'NO_DATA';
    if (daysLeft !== null && daysLeft <= 14) {
      add(
        daysLeft <= 7 ? 'High' : 'Medium',
        'Raw Stock',
        `${rm.name} will last ~${daysLeft} day${daysLeft === 1 ? '' : 's'} at current burn`,
        `Stock ${stockQty} ${rm.unit} · avg burn ${avgDailyUsed} ${rm.unit}/day (${used30d} ${rm.unit} in 30d).`,
        `Order ${rm.unit} before production stops.`,
        rm.name
      );
    }
    return {
      id: rm.id,
      name: rm.name,
      unit: rm.unit,
      stockQty,
      avgCost: round2(Number(rm.avgCost || 0)),
      used30d,
      avgDailyUsed,
      daysLeft,
      totalIssued,
      totalWaste,
      wastePct,
      status,
    };
  });

  // Operating Profit Bridge: exclude job-linked overhead (already inside prodCostPerSqFt) and use gross wages
  const linkedExpenseIds = new Set();
  for (const job of data.contractJobs || []) {
    for (const id of job.expenseIds || []) linkedExpenseIds.add(id);
  }
  const activeExpRows = (data.expenses || []).filter((e) => e.status !== 'VOID' && inPeriod(e.date));
  const unlinkedExpenses = round2(
    activeExpRows.filter((e) => !linkedExpenseIds.has(e.id)).reduce((s, e) => s + Number(e.amount || 0), 0)
  );
  const linkedOverheadExcluded = round2(periodExpenses - unlinkedExpenses);
  const grossOwnWages = round2(
    (data.salaryPayouts || [])
      .filter((p) => inPeriod(p.date))
      .reduce((s, p) => s + Number(p.grossEarned != null ? p.grossEarned : p.netPaid || 0), 0)
  );
  const contractorChargesPeriod = round2(contractors.reduce((s, c) => s + Number(c.charge || 0), 0));
  const grossEstMargin = costCoverage > 0 ? round2(costCoverage - estimatedCost) : null;
  const estNetOperating =
    grossEstMargin !== null ? round2(grossEstMargin - unlinkedExpenses - grossOwnWages) : null;
  const profitBridge = {
    salesExTax: round2(salesExTax),
    costCoverage: round2(costCoverage),
    estimatedCost: round2(estimatedCost),
    grossEstMargin,
    contractorCharges: contractorChargesPeriod,
    expenses: periodExpenses,
    unlinkedExpenses,
    linkedOverheadExcluded,
    ownWages: grossOwnWages,
    estNetOperating,
    netMarginPct:
      estNetOperating !== null && costCoverage > 0 ? round2((estNetOperating / costCoverage) * 100) : null,
  };

  return {
    findings,
    products: productsRanked,
    customers: customersRanked,
    growth: {
      poVariances,
      expenseSpikes,
      contractors,
      pressScale,
      productMix,
      rawBurn,
      profitBridge,
      staffing: { activeStaffCount, activeWages, dryingHours, openOrdersQty, verdict: staffingVerdict },
      partySegments,
    },
    metrics: {
      salesExTax: round2(salesExTax),
      invoiced: salesBreakdown(activeBills, data.creditNotes),
      documentSales: documentSales(data.bills, data.creditNotes, period),
      estimatedCost: round2(estimatedCost),
      estimatedGrossMargin: round2(costCoverage - estimatedCost),
      costCoverage: round2(costCoverage),
      yieldPct,
      rejectionPct,
      cashIn,
      cashOut,
      netCashflow: round2(cashIn - cashOut),
      dryingLossValue,
      dryingLossUnknown,
      rawStockValue: round2(
        (data.rawMaterials || []).reduce((sum, item) => sum + Number(item.stockQty || 0) * Number(item.avgCost || 0), 0)
      ),
      finishedStockValue: round2(
        (data.finishedProducts || []).reduce(
          (sum, item) => sum + Number(item.sheetStock || 0) * Number(item.sqftPerSheet || 32) * Number(item.prodCostPerSqFt || 0),
          0
        )
      ),
      receivables: round2((data.parties || []).reduce((sum, item) => sum + Number(item.balance || 0), 0)),
      supplierDues: supplierPosition.payable,
      supplierRefundsDue: supplierPosition.receivable,
      contractorDues: round2(
        (data.contractors || []).reduce((s, c) => s + Math.max(0, contractorSettlement(data, { contractorId: c.id }).account), 0)
      ),
      expenses: periodExpenses,
    },
  };
}
