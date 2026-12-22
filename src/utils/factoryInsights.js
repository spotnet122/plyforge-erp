import { salesBreakdown, documentSales, supplierBalances, payrollCorrectionPayments } from './finance.js';
import { contractorSettlement } from './handover.js';
import { dispatchLines } from './dispatch.js';
import { round2, todayISO } from './plywoodMath.js';

const daysSince = (date, asOf) =>
  Math.max(0, Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000));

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
    if (job.status === 'ISSUED' && daysSince(job.date, asOf) >= 3) {
      add(
        'High',
        'Contractor',
        `${job.number} is awaiting receipt`,
        `${job.contractorName} has held issued material for ${daysSince(job.date, asOf)} days.`,
        'Ask for the finished, rejected, returned, consumed and wasted quantities.',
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
        const classified = (data.qualityDispositions || [])
          .filter((item) => item.jobId === job.id && item.productId === output.productId)
          .reduce((sum, item) => sum + Number(item.qty || 0), 0);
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
    const jobRef = (data.contractJobs || []).find(j => j.id === record.jobId)?.number || 'unlinked job';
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
    const credited = (data.creditNotes || []).filter((note) => note.origBillNumber === bill.billNumber);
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
  return {
    findings,
    products: productsRanked,
    customers: customersRanked,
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
