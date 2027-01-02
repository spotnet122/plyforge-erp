import { getCEORules } from './ceoRules.js';
import { plannedDemand, jobPortion, allocatePress } from './registers.js';
import { dailyActual } from './factoryCEO.js';
import { purchaseComparables, receiptRates } from './purchasing.js';
import { round2, todayISO, fmtINR } from './plywoodMath.js';
import { analyzeFactory } from './factoryInsights.js';

const DAY_MS = 86400000;
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const parseDay = (d) => Date.parse(`${String(d || '').slice(0, 10)}T00:00:00Z`);
const daysBetween = (from, to) => {
  const a = parseDay(from);
  const b = parseDay(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.floor((b - a) / DAY_MS);
};
const key = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase();

export { getCEORules } from './ceoRules.js';
/**
 * Splits comparable purchase receipts (exact same rawId, unit, grade, thickness)
 * into Same Supplier vs Other Suppliers with landed cost, reject %, usable cost,
 * and estimated ₹ saving on the current order quantity.
 */
export function analyzeSupplierComparison(purchaseBills = [], spec = {}, currentInput = {}) {
  const comparable = purchaseComparables(purchaseBills, spec);
  const current = receiptRates(currentInput);
  const currentQty = Math.max(0, n(currentInput.qty));
  const currentSupplierId = String(currentInput.supplierId || '');

  const enrich = (bill) => {
    const r = receiptRates(bill);
    return { ...bill, ...r, reference: bill.grnNumber || bill.id, party: bill.supplierName || 'Supplier' };
  };

  const sameRows = comparable.filter((b) => currentSupplierId && b.supplierId === currentSupplierId).map(enrich);

  const avgOf = (rows, field) => {
    const vals = rows.map((r) => r[field]).filter((v) => v !== null && v !== undefined && Number.isFinite(v));
    if (!vals.length) return null;
    return round2(vals.reduce((a, b) => a + b, 0) / vals.length);
  };

  const lastSame = sameRows[0] || null;
  const currentLanded =
    current.landed !== null && current.landed > 0
      ? round2(current.landed)
      : n(currentInput.rate) > 0
        ? round2(n(currentInput.rate))
        : null;
  const sameSupplier = {
    count: sameRows.length,
    rows: sameRows,
    last: lastSame,
    avgLanded: avgOf(sameRows, 'landed'),
    avgRejectPct: avgOf(sameRows, 'rejectPct'),
    avgUsable: avgOf(sameRows, 'usable'),
    diffVsLast: lastSame && currentLanded !== null && lastSame.landed !== null ? round2(currentLanded - lastSame.landed) : null,
    diffPctVsLast:
      lastSame && currentLanded !== null && lastSame.landed > 0
        ? round2(((currentLanded - lastSame.landed) / lastSame.landed) * 100)
        : null,
    extraCostOnQty:
      lastSame && currentLanded !== null && lastSame.landed !== null && currentQty > 0
        ? round2((currentLanded - lastSame.landed) * currentQty)
        : null,
  };

  // Group other suppliers by supplierId (or normalized name fallback).
  const byOther = new Map();
  for (const bill of comparable) {
    if (currentSupplierId && bill.supplierId === currentSupplierId) continue;
    const sKey = bill.supplierId || key(bill.supplierName);
    if (!sKey) continue;
    const item = byOther.get(sKey) || {
      supplierId: bill.supplierId || sKey,
      supplierName: bill.supplierName || 'Supplier',
      rows: [],
    };
    item.rows.push(enrich(bill));
    byOther.set(sKey, item);
  }

  const others = [...byOther.values()]
    .map((g) => {
      const latest = g.rows[0];
      const landed = latest.landed !== null ? round2(latest.landed) : null;
      const rejectPct = avgOf(g.rows, 'rejectPct');
      const usableCost = avgOf(g.rows, 'usable');
      const deltaVsCurrent = currentLanded !== null && landed !== null ? round2(currentLanded - landed) : null;
      const savingOnQty = deltaVsCurrent !== null && currentQty > 0 ? round2(deltaVsCurrent * currentQty) : null;
      return {
        supplierId: g.supplierId,
        supplierName: g.supplierName,
        count: g.rows.length,
        lastDate: latest.date || '',
        lastRef: latest.reference,
        lastQuoted: round2(latest.quoted),
        lastLanded: landed,
        avgLanded: avgOf(g.rows, 'landed'),
        rejectPct,
        usableCost,
        deltaVsCurrent,
        savingOnQty,
      };
    })
    .sort((a, b) => (a.lastLanded ?? Infinity) - (b.lastLanded ?? Infinity));

  const bestOther = others.find((o) => o.lastLanded !== null) || null;
  const withReject = others.filter((o) => o.rejectPct !== null);
  const lowestRejectOther = withReject.length ? [...withReject].sort((a, b) => a.rejectPct - b.rejectPct)[0] : null;

  return {
    current: {
      quoted: round2(current.quoted),
      landed: currentLanded,
      rejectPct: current.rejectPct !== null ? round2(current.rejectPct) : null,
      usable: current.usable !== null ? round2(current.usable) : null,
      qty: currentQty,
    },
    sameSupplier,
    others,
    bestOther,
    lowestRejectOther,
  };
}

/**
 * Analyzes Same Dealer vs Other Dealers sales rates, live margin guard,
 * and dealer credit / overdue risk for the Billing & Quotation screen.
 */
export function analyzeDealerComparison({
  bills = [],
  creditNotes = [],
  parties = [],
  product = null,
  partyId = '',
  draftRate = '',
  draftDisc = 0,
  draftQty = 0,
  settings = {},
  asOf = todayISO(),
} = {}) {
  const rules = getCEORules(settings);
  const activeBills = bills.filter((b) => b.status !== 'VOID' && ['GST', 'NON_GST'].includes(b.billType));
  const party = parties.find((p) => p.id === partyId) || null;
  const qty = Math.max(0, n(draftQty));
  const rateNum = draftRate === '' || draftRate === null || draftRate === undefined ? null : n(draftRate);
  const discPct = Math.min(100, Math.max(0, n(draftDisc)));
  const currentEffective = rateNum !== null ? round2(rateNum * (1 - discPct / 100)) : null;

  const sameRows = [];
  const otherRows = [];
  if (product?.id) {
    for (const bill of activeBills) {
      for (const item of bill.items || []) {
        const sameSku = item.productId === product.id;
        if (!sameSku) continue;
        const eff = round2(n(item.ratePerSqFt) * (1 - n(item.discountPct) / 100));
        const entry = {
          id: bill.id,
          reference: bill.billNumber,
          date: bill.date,
          partyId: bill.partyId,
          party: bill.partyName || 'Dealer',
          qty: n(item.qty),
          rate: round2(n(item.ratePerSqFt)),
          discountPct: n(item.discountPct),
          effectiveRate: eff,
        };
        if (partyId && bill.partyId === partyId) sameRows.push(entry);
        else otherRows.push(entry);
      }
    }
  }
  const byDateDesc = (a, b) => String(b.date || '').localeCompare(String(a.date || ''));
  sameRows.sort(byDateDesc);
  otherRows.sort(byDateDesc);

  const avgEff = (rows) => (rows.length ? round2(rows.reduce((s, r) => s + r.effectiveRate, 0) / rows.length) : null);
  const lastSame = sameRows[0] || null;

  // Dealer credit & overdue check
  let overdueAmount = 0;
  let maxOverdueDays = 0;
  let openBills = 0;
  if (party) {
    for (const bill of activeBills.filter((b) => b.partyId === party.id)) {
      const credited = creditNotes
        .filter((c) => c.origBillNumber === bill.billNumber && c.status !== 'VOID')
        .reduce((s, c) => s + n(c.grandTotal), 0);
      const due = Math.max(0, n(bill.grandTotal) - n(bill.paidAmount) - credited);
      if (due <= 0.01) continue;
      openBills += 1;
      const age = daysBetween(bill.date, asOf);
      const limitDays = n(party.creditDays) > 0 ? n(party.creditDays) : rules.creditDays;
      if (age !== null && age > limitDays) {
        overdueAmount += due;
        maxOverdueDays = Math.max(maxOverdueDays, age - limitDays);
      }
    }
  }
  const balance = round2(n(party?.balance));
  const creditLimit = n(party?.creditLimit);
  const isOverLimit = creditLimit > 0 && balance > creditLimit;

  const otherEffs = otherRows.map((r) => r.effectiveRate);
  const minOther = otherEffs.length ? round2(Math.min(...otherEffs)) : null;
  const maxOther = otherEffs.length ? round2(Math.max(...otherEffs)) : null;
  const bestDealerRow = otherRows.length ? [...otherRows].sort((a, b) => b.effectiveRate - a.effectiveRate)[0] : null;

  // Live margin guard
  const costPerSqFt = n(product?.prodCostPerSqFt);
  const sqft = Math.max(0, n(product?.sqftPerSheet) || 32);
  let marginGuard = {
    status: 'UNKNOWN',
    costPerSqFt,
    currentEffectiveRate: currentEffective,
    targetMarginPct: rules.targetMarginPct,
    marginPct: null,
    profitPerSheet: null,
    totalProfit: null,
    suggestedRate: costPerSqFt > 0 ? round2(costPerSqFt / (1 - Math.min(90, rules.targetMarginPct) / 100)) : null,
    shortfallRs: null,
  };
  if (costPerSqFt > 0 && currentEffective !== null && currentEffective > 0) {
    const marginPct = round2(((currentEffective - costPerSqFt) / currentEffective) * 100);
    const profitPerSheet = round2((currentEffective - costPerSqFt) * sqft);
    const suggested = round2(costPerSqFt / (1 - Math.min(90, rules.targetMarginPct) / 100));
    const status = marginPct < 0 ? 'LOSS' : marginPct < rules.targetMarginPct ? 'THIN' : 'OK';
    marginGuard = {
      ...marginGuard,
      status,
      marginPct,
      profitPerSheet,
      totalProfit: qty > 0 ? round2(profitPerSheet * qty) : null,
      suggestedRate: suggested,
      shortfallRs: currentEffective < suggested && qty > 0 ? round2((suggested - currentEffective) * sqft * qty) : 0,
    };
  }

  return {
    sameDealer: {
      count: sameRows.length,
      last: lastSame,
      avgEffective: avgEff(sameRows),
      diffVsLast: lastSame && currentEffective !== null ? round2(currentEffective - lastSame.effectiveRate) : null,
      balance,
      creditLimit,
      openBills,
      overdueAmount: round2(overdueAmount),
      maxOverdueDays,
      isOverLimit,
      isOverdue: overdueAmount > 0,
      creditDays: n(party?.creditDays) > 0 ? n(party.creditDays) : rules.creditDays,
    },
    others: {
      count: otherRows.length,
      minEffective: minOther,
      avgEffective: avgEff(otherRows),
      maxEffective: maxOther,
      bestDealer: bestDealerRow?.party || '',
      rows: otherRows.slice(0, 12),
    },
    marginGuard,
  };
}

/**
 * Links attendance + OT + production batches + contractor jobs + open sales orders
 * to quantify workforce productivity, low-output wage loss, demand vs staff gap,
 * and true own-press vs contractor cost per accepted sheet.
 */
export function analyzeManpowerAndDemand(data = {}, asOf = todayISO()) {
  const employees = data.employees || [];
  const empById = new Map(employees.map((e) => [e.id, e]));
  const attendance = data.attendance || {};
  const batches = data.productionBatches || [];
  const jobs = data.contractJobs || [];
  const products = data.finishedProducts || [];
  const salesOrders = data.salesOrders || [];

  // Aggregate daily attendance & wage cost over the last 30 days
  const dayStats = new Map();
  const ensureDay = (d) => {
    if (!dayStats.has(d)) {
      dayStats.set(d, {
        date: d,
        workerDays: 0,
        headcount: 0,
        otHours: 0,
        wageCost: 0,
        acceptedSheets: 0,
        rejectedSheets: 0,
        hasAttendance: false,
        hasOutput: false,
      });
    }
    return dayStats.get(d);
  };

  for (const [compoundKey, rec] of Object.entries(attendance)) {
    const [empId, dateStr] = compoundKey.split('__');
    if (!dateStr) continue;
    const age = daysBetween(dateStr, asOf);
    if (age === null || age < 0 || age >= 30) continue;
    const status = rec?.status;
    if (status !== 'P' && status !== 'HD') continue;
    const emp = empById.get(empId);
    const weight = status === 'P' ? 1 : 0.5;
    const ot = Math.max(0, n(rec?.otHours));
    const dailyBase = emp ? (emp.payType === 'MONTHLY' ? n(emp.basePay) / 30 : n(emp.basePay)) : 0;
    const otCost = emp ? ot * n(emp.otRatePerHr) : 0;
    const entry = ensureDay(dateStr);
    entry.workerDays += weight;
    entry.headcount += 1;
    entry.otHours += ot;
    if (!emp?.inContract) entry.wageCost += dailyBase * weight + otCost;
    entry.hasAttendance = true;
  }

  const dates = new Set([...batches.map((b) => b.date), ...jobs.map((j) => j.approvedOn || j.receivedOn || j.date)]);
  for (const date of dates) {
    const age = daysBetween(date, asOf);
    if (age == null || age < 0 || age >= 30) continue;
    const actual = dailyActual(data, date);
    if (!actual.accepted && !actual.reject) continue;
    const entry = ensureDay(date);
    entry.acceptedSheets = actual.accepted;
    entry.rejectedSheets = actual.reject;
    entry.hasOutput = true;
  }

  const allDays = [...dayStats.values()].sort((a, b) => a.date.localeCompare(b.date));
  const productiveDays = allDays.filter((d) => d.workerDays > 0 && d.acceptedSheets > 0);
  const totalProdWorkerDays = productiveDays.reduce((s, d) => s + d.workerDays, 0);
  // Output belongs to the recorded production/approval date even when attendance
  // was marked on a different date. Keep full totals separate from matched
  // samples used to calculate productivity/wages.
  const totalProdSheets = allDays.reduce((s, d) => s + d.acceptedSheets, 0);
  const matchedProdSheets = productiveDays.reduce((s, d) => s + d.acceptedSheets, 0);
  const totalProdWages = productiveDays.reduce((s, d) => s + d.wageCost, 0);
  const unmatchedOutputDays = allDays.filter((d) => d.hasOutput && !d.hasAttendance);
  const unmatchedAttendanceDays = allDays.filter((d) => d.hasAttendance && !d.hasOutput);
  const unmatchedOutputQty = unmatchedOutputDays.reduce((s, d) => s + d.acceptedSheets, 0);
  const approvedJobs = jobs.filter((job) => {
    const age = daysBetween(job.approvedOn || job.receivedOn || job.date, asOf);
    return ['APPROVED', 'SETTLED'].includes(job.status) && age !== null && age >= 0 && age < 30;
  });
  // Work assigned to an approved job may have occurred before approval. Do not
  // fabricate a daily headcount; report the recorded job hours separately so
  // staff can reconcile work allocation with the approval-date production.
  const approvedJobHours = approvedJobs.map((job) => ({
    jobId: job.id,
    hours: (data.assignments || []).filter((a) => a.jobId === job.id && a.date >= job.date && a.date <= (job.approvedOn || job.receivedOn || job.date))
      .reduce((sum, a) => sum + Math.max(0, n(a.hours)), 0),
  }));
  const incompleteProductivity = unmatchedOutputDays.length > 0 || unmatchedAttendanceDays.length > 0 || productiveDays.length === 0;

  const avgSheetsPerWorkerDay = totalProdWorkerDays > 0 ? round2(matchedProdSheets / totalProdWorkerDays) : null;
  const avgWagePerSheet = matchedProdSheets > 0 ? round2(totalProdWages / matchedProdSheets) : null;
  const avgActiveWorkerDays = productiveDays.length
    ? round2(totalProdWorkerDays / productiveDays.length)
    : allDays.filter((d) => d.workerDays > 0).length
      ? round2(
          allDays.filter((d) => d.workerDays > 0).reduce((s, d) => s + d.workerDays, 0) /
            allDays.filter((d) => d.workerDays > 0).length
        )
      : employees.length || 0;

  // Benchmark: median of sheetsPerWorkerDay across productive days (resistant to one outlier day)
  const ratios = productiveDays.map((d) => d.acceptedSheets / d.workerDays).sort((a, b) => a - b);
  const benchmarkSheetsPerWorkerDay = ratios.length ? round2(ratios[Math.floor(ratios.length / 2)]) : null;

  // Latest active attendance day (prefer today if present)
  const todayEntry = dayStats.get(asOf) || null;
  const latestDay =
    todayEntry && (todayEntry.hasAttendance || todayEntry.hasOutput)
      ? todayEntry
      : allDays.at(-1) || null;

  let lowOutputFlag = null;
  if (latestDay?.hasOutput && latestDay.workerDays > 0 && benchmarkSheetsPerWorkerDay && productiveDays.length >= 2) {
    const actualRatio = latestDay.acceptedSheets / latestDay.workerDays;
    const expectedSheets = Math.round(latestDay.workerDays * benchmarkSheetsPerWorkerDay);
    if (actualRatio < benchmarkSheetsPerWorkerDay * 0.85) {
      const pctDrop = round2((1 - actualRatio / benchmarkSheetsPerWorkerDay) * 100);
      const shortfallSheets = Math.max(0, expectedSheets - latestDay.acceptedSheets);
      const estimatedWageLoss = round2(latestDay.wageCost * (1 - actualRatio / benchmarkSheetsPerWorkerDay));
      lowOutputFlag = {
        date: latestDay.date,
        workerDays: round2(latestDay.workerDays),
        actualSheets: latestDay.acceptedSheets,
        expectedSheets,
        shortfallSheets,
        pctDrop,
        wageCost: round2(latestDay.wageCost),
        estimatedWageLoss,
      };
    }
  } else if (latestDay?.hasOutput && latestDay.workerDays > 0 && latestDay.acceptedSheets === 0 && latestDay.wageCost > 0) {
    lowOutputFlag = {
      date: latestDay.date,
      workerDays: round2(latestDay.workerDays),
      actualSheets: 0,
      expectedSheets: null,
      shortfallSheets: null,
      pctDrop: 100,
      wageCost: round2(latestDay.wageCost),
      estimatedWageLoss: round2(latestDay.wageCost),
    };
  }

  // Order demand vs 7-day & 14-day workforce capacity
  const openOrders = salesOrders.filter((o) => o.status === 'OPEN');
  const plan = plannedDemand(products, openOrders, jobs, asOf);
  const { openOrderQty, restockQty, totalDemand } = plan;

  const weeklyCapacity =
    benchmarkSheetsPerWorkerDay && avgActiveWorkerDays > 0
      ? Math.round(avgActiveWorkerDays * benchmarkSheetsPerWorkerDay * 6) // 6 working days / week
      : null;
  const biweeklyCapacity = weeklyCapacity !== null ? weeklyCapacity * 2 : null;
  const gap7d = weeklyCapacity !== null ? totalDemand - weeklyCapacity : null;
  const contractorPipelineQty = jobs
    .filter((j) => ['ISSUED', 'RECEIVED'].includes(j.status))
    .reduce((s, j) => s + (j.outputs || []).reduce((os, o) => os + n(o.goodQty), 0), 0);

  let demandStatus = 'NO_DATA';
  if (weeklyCapacity !== null && totalDemand > 0) {
    if (gap7d > 0) demandStatus = 'SHORT_STAFF';
    else if (totalDemand < weeklyCapacity * 0.65) demandStatus = 'IDLE';
    else demandStatus = 'BALANCED';
  }

  const extraWorkerDaysNeeded =
    gap7d !== null && gap7d > 0 && benchmarkSheetsPerWorkerDay > 0 ? Math.ceil(gap7d / benchmarkSheetsPerWorkerDay) : 0;

  // Own press vs contractor true unit cost per accepted sheet
  const ownBySku = new Map();
  for (const batch of batches) {
    allocatePress(ownBySku, batch);
  }
  const ctrBySku = new Map();
  for (const job of jobs.filter((j) => ['APPROVED', 'SETTLED'].includes(j.status))) {
    const totalGood = (job.outputs || []).reduce((s, o) => s + n(o.goodQty), 0);
    if (totalGood <= 0) continue;

    for (const o of job.outputs || []) {
      const g = n(o.goodQty);
      if (g <= 0) continue;
      const row = ctrBySku.get(o.productId) || { cost: 0, qty: 0 };
      row.cost += jobPortion(job, o, products);
      row.qty += g;
      ctrBySku.set(o.productId, row);
    }
  }
  const prodNames = new Map(products.map((p) => [p.id, `${p.name} (${p.thickness || p.sizeId || ''})`.trim()]));
  const costCompare = [...new Set([...ownBySku.keys(), ...ctrBySku.keys()])]
    .filter((id) => ownBySku.has(id) && ctrBySku.has(id))
    .map((id) => {
      const o = ownBySku.get(id);
      const c = ctrBySku.get(id);
      const ownPerSheet = round2(o.cost / o.qty);
      const ctrPerSheet = round2(c.cost / c.qty);
      const diff = round2(ctrPerSheet - ownPerSheet);
      return {
        productId: id,
        name: prodNames.get(id) || id,
        ownPerSheet,
        ownQty: o.qty,
        ctrPerSheet,
        ctrQty: c.qty,
        diff,
        winner: Math.abs(diff) < 1 ? 'TIE' : diff > 0 ? 'IN_HOUSE' : 'CONTRACTOR',
      };
    });

  return {
    activeEmployees: employees.length,
    avgActiveWorkerDays,
    avgSheetsPerWorkerDay,
    benchmarkSheetsPerWorkerDay,
    avgWagePerSheet,
    totalProdSheets30d: totalProdSheets,
    matchedProdSheets30d: matchedProdSheets,
    productivityCoverage: {
      incomplete: incompleteProductivity,
      matchedDays: productiveDays.length,
      unmatchedOutputDays: unmatchedOutputDays.length,
      unmatchedAttendanceDays: unmatchedAttendanceDays.length,
      unmatchedOutputQty,
      approvedJobs: approvedJobHours.length,
      jobsWithRecordedHours: approvedJobHours.filter((job) => job.hours > 0).length,
      recordedJobHours: round2(approvedJobHours.reduce((sum, job) => sum + job.hours, 0)),
    },
    totalProdWages30d: round2(totalProdWages),
    latestDay: latestDay
      ? {
          ...latestDay,
          wageCost: round2(latestDay.wageCost),
          sheetsPerWorkerDay: latestDay.hasOutput && latestDay.workerDays > 0 ? round2(latestDay.acceptedSheets / latestDay.workerDays) : null,
          wagePerSheet: latestDay.hasAttendance && latestDay.acceptedSheets > 0 ? round2(latestDay.wageCost / latestDay.acceptedSheets) : null,
        }
      : null,
    lowOutputFlag,
    demandGap: {
      ...plan,
      restockQty,
      totalDemand,
      weeklyCapacity,
      biweeklyCapacity,
      gap7d,
      contractorPipelineQty,
      extraWorkerDaysNeeded,
      status: demandStatus,
    },
    costCompare,
    recentDays: allDays.slice(-7).map((d) => ({
      date: d.date,
      workerDays: round2(d.workerDays),
      acceptedSheets: d.acceptedSheets,
      wageCost: round2(d.wageCost),
      sheetsPerWorkerDay: d.hasOutput && d.workerDays > 0 ? round2(d.acceptedSheets / d.workerDays) : null,
    })),
  };
}

/**
 * Analyzes generator diesel efficiency, dead stock cash traps,
 * and contractor waste/rejection ranking.
 */
export function analyzeEfficiencyAndTraps(data = {}, asOf = todayISO()) {
  const rules = getCEORules(data.settings);
  const fuelLogs = [...(data.ceoFuelLogs || [])].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const totalLitres = round2(fuelLogs.reduce((s, f) => s + n(f.litres), 0));
  const totalFuelCost = round2(fuelLogs.reduce((s, f) => s + n(f.cost), 0));
  const totalFuelHours = round2(fuelLogs.reduce((s, f) => s + n(f.hours), 0));
  const litresPerHour = totalFuelHours > 0 ? round2(totalLitres / totalFuelHours) : null;

  let sheetsOnFuelDays = 0;
  const fuelDates = new Set(fuelLogs.map((f) => f.date));
  for (const day of fuelDates) sheetsOnFuelDays += dailyActual(data, day).accepted;
  const costPer100Sheets = sheetsOnFuelDays > 0 ? round2((totalFuelCost / sheetsOnFuelDays) * 100) : null;

  const latestFuel = fuelLogs.at(-1) || null;
  let dieselSpike = null;
  if (latestFuel && n(latestFuel.hours) > 0 && litresPerHour && fuelLogs.length >= 2) {
    const latestRate = n(latestFuel.litres) / n(latestFuel.hours);
    if (latestRate > litresPerHour * (1 + rules.dieselSpikePct / 100)) {
      dieselSpike = {
        date: latestFuel.date,
        generator: latestFuel.generator,
        latestLitresPerHr: round2(latestRate),
        avgLitresPerHr: litresPerHour,
        spikePct: round2((latestRate / litresPerHour - 1) * 100),
      };
    }
  }

  // Dead stock cash trap
  const bills = (data.bills || []).filter((b) => b.status !== 'VOID' && ['GST', 'NON_GST'].includes(b.billType));
  const lastBilledBySku = new Map();
  for (const bill of bills) {
    for (const item of bill.items || []) {
      const prev = lastBilledBySku.get(item.productId);
      if (!prev || bill.date > prev) lastBilledBySku.set(item.productId, bill.date);
    }
  }
  const deadStock = [];
  for (const p of data.finishedProducts || []) {
    const stock = n(p.sheetStock);
    if (stock <= 0) continue;
    const lastDate = lastBilledBySku.get(p.id) || null;
    const daysIdle = lastDate ? daysBetween(lastDate, asOf) : null;
    const isStale = daysIdle !== null ? daysIdle >= rules.deadStockDays : false;
    if (!isStale) continue;
    const value = round2(stock * (n(p.sqftPerSheet) || 32) * n(p.prodCostPerSqFt));
    const suggestedDiscountPct = daysIdle >= 90 ? 10 : 5;
    deadStock.push({
      productId: p.id,
      name: p.name,
      thickness: p.thickness || '',
      size: p.sizeId || '',
      sheetStock: stock,
      lastBilledDate: lastDate,
      daysIdle,
      lockedValue: value,
      suggestedDiscountPct,
      cashReleaseEstimate: round2(value * (1 - suggestedDiscountPct / 100)),
    });
  }
  deadStock.sort((a, b) => b.lockedValue - a.lockedValue);

  // Contractor waste & rejection ranking
  const contractorStats = new Map();
  for (const job of (data.contractJobs || []).filter((j) => ['APPROVED', 'SETTLED'].includes(j.status))) {
    const cid = job.contractorId || key(job.contractorName);
    const entry = contractorStats.get(cid) || {
      contractorId: cid,
      name: job.contractorName || 'Contractor',
      jobs: 0,
      acceptedQty: 0,
      rejectedQty: 0,
      issuedQty: 0,
      wasteQty: 0,
      wasteValue: 0,
      totalCharge: 0,
    };
    entry.jobs += 1;
    entry.totalCharge += n(job.charge);
    for (const o of job.outputs || []) {
      entry.acceptedQty += n(o.goodQty);
      entry.rejectedQty += n(o.rejectedQty);
    }
    for (const m of job.materials || []) {
      entry.issuedQty += n(m.qty);
      const ret = (job.rawReturns || []).find((r) => r.rawId === m.rawId);
      if (ret) {
        entry.wasteQty += n(ret.wasteQty);
        entry.wasteValue += n(ret.wasteQty) * n(m.unitCost);
      }
    }
    contractorStats.set(cid, entry);
  }
  const contractorRanking = [...contractorStats.values()]
    .map((c) => {
      const totalOut = c.acceptedQty + c.rejectedQty;
      return {
        ...c,
        totalCharge: round2(c.totalCharge),
        wasteValue: round2(c.wasteValue),
        rejectPct: totalOut > 0 ? round2((c.rejectedQty / totalOut) * 100) : 0,
        wastePct: c.issuedQty > 0 ? round2((c.wasteQty / c.issuedQty) * 100) : 0,
      };
    })
    .sort((a, b) => b.wasteValue + b.rejectedQty - (a.wasteValue + a.rejectedQty));

  return {
    fuel: {
      entries: fuelLogs.length,
      totalLitres,
      totalFuelCost,
      totalFuelHours,
      litresPerHour,
      costPer100Sheets,
      dieselSpike,
    },
    deadStock,
    deadStockTotalValue: round2(deadStock.reduce((s, d) => s + d.lockedValue, 0)),
    contractorRanking,
  };
}

/**
 * Produces the CEO Profit Leaks & Growth Playbook ranked by ₹ impact.
 */
export function buildCEOPlaybook(data = {}, asOf = todayISO()) {
  const rules = getCEORules(data.settings);
  const insights = analyzeFactory(data, asOf);
  const manpower = analyzeManpowerAndDemand(data, asOf);
  const traps = analyzeEfficiencyAndTraps(data, asOf);
  const items = [];
  const push = (id, kind, category, title, impactRs, evidence, action, nav, draft = '') => {
    items.push({ id, kind, category, title, impactRs: round2(Math.max(0, n(impactRs))), evidence, action, nav, draft });
  };

  // 1. Supplier switch savings (matched strictly on rawId + unit + grade + thickness)
  const specKeys = new Set();
  const latestBySpec = [...(data.purchaseBills || [])]
    .filter((b) => n(b.qty) > 0 && b.rawId)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (const bill of latestBySpec) {
    const spec = {
      rawId: bill.rawId,
      unit: bill.unit,
      grade: bill.purchaseDetails?.grade || '',
      thickness: bill.purchaseDetails?.thickness || '',
    };
    const sk = `${spec.rawId}|${key(spec.unit)}|${key(spec.grade)}|${key(spec.thickness)}`;
    if (specKeys.has(sk)) continue;
    specKeys.add(sk);
    const cmp = analyzeSupplierComparison(data.purchaseBills, spec, {
      supplierId: bill.supplierId,
      qty: bill.qty,
      rate: bill.rate,
      freight: bill.freight,
      rejectedQty: bill.rejectedQty,
    });
    if (cmp.bestOther && cmp.bestOther.savingOnQty > 100) {
      push(
        `sup-save-${sk}`,
        'SAVE',
        'Purchase',
        `Switch ${bill.rawName} to ${cmp.bestOther.supplierName}`,
        cmp.bestOther.savingOnQty,
        `${bill.grnNumber} (${bill.supplierName}) ₹${cmp.current.landed}/${bill.unit} vs ${cmp.bestOther.supplierName} ₹${cmp.bestOther.lastLanded}/${bill.unit} on ${bill.qty} ${bill.unit}.`,
        `Request updated quote from ${cmp.bestOther.supplierName} (reject avg ${cmp.bestOther.rejectPct ?? 'N/A'}%) before next PO.`,
        'production'
      );
    }
  }

  // 2. Thin / negative margin SKUs
  for (const prod of insights.products || []) {
    if (prod.marginPct === null || prod.qty <= 0 || prod.marginPct >= rules.targetMarginPct) continue;
    const sku = (data.finishedProducts || []).find((p) => p.id === prod.productId);
    const costPerSqFt = n(sku?.prodCostPerSqFt);
    const sqft = n(sku?.sqftPerSheet) || 32;
    const targetRev =
      costPerSqFt > 0 ? (costPerSqFt / (1 - Math.min(90, rules.targetMarginPct) / 100)) * sqft * prod.qty : prod.revenue;
    const gap = Math.max(0, targetRev - prod.revenue);
    if (gap > 50) {
      push(
        `margin-${prod.productId}`,
        'LEAK',
        'Pricing',
        `${prod.name} (${prod.size}) below ${rules.targetMarginPct}% target margin`,
        gap,
        `Sold ${prod.qty} sh at ${prod.marginPct}% est. margin (sales ${fmtINR(prod.revenue)}).`,
        `Review selling rate toward ₹${round2(costPerSqFt / (1 - Math.min(90, rules.targetMarginPct) / 100))}/Sq.Ft before next quote.`,
        'billing'
      );
    }
  }

  // 3. Manpower low output wage loss
  if (manpower.lowOutputFlag && manpower.lowOutputFlag.estimatedWageLoss > 0) {
    const f = manpower.lowOutputFlag;
    push(
      `mp-low-${f.date}`,
      'LEAK',
      'Manpower',
      `Low output on ${f.date} (−${f.pctDrop}% vs normal)`,
      f.estimatedWageLoss,
      `${f.workerDays} worker-days paid ${fmtINR(f.wageCost)} for ${f.actualSheets} sheets${f.expectedSheets !== null ? ` (expected ~${f.expectedSheets})` : ''}.`,
      'Record breakdown/power-cut reason and rebalance press crew before next shift.',
      'workforce'
    );
  }

  // 4. Demand vs staffing gap
  if (manpower.demandGap.status === 'SHORT_STAFF') {
    const g = manpower.demandGap;
    push(
      'mp-gap-7d',
      'GROWTH',
      'Capacity',
      `Order demand exceeds weekly staff capacity by ${g.gap7d} sheets`,
      0,
      `Demand ${g.totalDemand} sheets (${g.openOrderQty} open orders + ${g.restockQty} restock) vs ~${g.weeklyCapacity}/wk capacity.`,
      `Add ~${g.extraWorkerDaysNeeded} worker-days, schedule OT, or route overflow to contractor.`,
      'workforce'
    );
  }

  // 5. Dead stock cash release
  for (const d of traps.deadStock.slice(0, 3)) {
    push(
      `dead-${d.productId}`,
      'CASH',
      'Stock',
      `Dead stock: ${d.name} (${d.size}) idle ${d.daysIdle} days`,
      d.lockedValue,
      `${d.sheetStock} sheets untouched since ${d.lastBilledDate} — ${fmtINR(d.lockedValue)} tied up.`,
      `Offer ${d.suggestedDiscountPct}% clearance bundle to dealers (releases ~${fmtINR(d.cashReleaseEstimate)}).`,
      'stock'
    );
  }

  // 6. Contractor waste & high rejection
  for (const c of traps.contractorRanking) {
    if (c.wasteValue > 200 || c.rejectPct > 5) {
      push(
        `ctr-waste-${c.contractorId}`,
        'LEAK',
        'Contractor',
        `${c.name}: ${c.wastePct}% waste / ${c.rejectPct}% reject`,
        c.wasteValue,
        `${c.jobs} approved jobs, ${c.wasteQty} wasted units (~${fmtINR(c.wasteValue)}), ${c.rejectedQty} rejected sheets.`,
        'Audit cutting/handling variance and compare against other contractors before next issue.',
        'contractor'
      );
    }
  }

  // 7. Diesel efficiency spike
  if (traps.fuel.dieselSpike) {
    const s = traps.fuel.dieselSpike;
    push(
      `fuel-${s.date}`,
      'LEAK',
      'Energy',
      `Diesel usage spiked +${s.spikePct}% on ${s.generator}`,
      0,
      `${s.date}: ${s.latestLitresPerHr} L/hr vs avg ${s.avgLitresPerHr} L/hr.`,
      'Inspect generator load, filter maintenance and pilferage check.',
      'ceo'
    );
  }

  // 8. Overdue dealer collections
  for (const bill of (data.bills || []).filter((b) => b.status !== 'VOID' && ['GST', 'NON_GST'].includes(b.billType))) {
    const credited = (data.creditNotes || [])
      .filter((c) => c.origBillNumber === bill.billNumber && c.status !== 'VOID')
      .reduce((s, c) => s + n(c.grandTotal), 0);
    const due = round2(Math.max(0, n(bill.grandTotal) - n(bill.paidAmount) - credited));
    const age = daysBetween(bill.date, asOf);
    if (due > 100 && age !== null && age > rules.creditDays) {
      push(
        `coll-${bill.id}`,
        'CASH',
        'Collections',
        `Collect overdue ${bill.billNumber} from ${bill.partyName}`,
        due,
        `Bill date ${bill.date} (${age} days old; credit rule ${rules.creditDays} days).`,
        'Send WhatsApp reminder with ledger reference.',
        'billing',
        `Hello ${bill.partyName}, gentle reminder regarding pending balance of ${fmtINR(due)} against bill ${bill.billNumber} dated ${bill.date}. Please share payment update.`
      );
    }
  }

  // 9. Top money-maker SKUs to push
  const topMoneyMakers = (insights.products || [])
    .filter((p) => p.estimatedMargin !== null && p.estimatedMargin > 0 && p.marginPct >= rules.targetMarginPct)
    .sort((a, b) => b.estimatedMargin - a.estimatedMargin)
    .slice(0, 5);

  items.sort((a, b) => b.impactRs - a.impactRs);
  const leaksTotalRs = round2(items.filter((i) => i.kind === 'LEAK' || i.kind === 'SAVE').reduce((s, i) => s + i.impactRs, 0));
  const cashUnlockRs = round2(items.filter((i) => i.kind === 'CASH').reduce((s, i) => s + i.impactRs, 0));

  return {
    rules,
    rankedActions: items,
    topMoneyMakers,
    leaksTotalRs,
    cashUnlockRs,
    manpower,
    traps,
    insights,
  };
}

/**
 * Generates a crisp, jargon-free WhatsApp-ready Daily CEO Brief.
 */
export function formatDailyCEOBrief(data = {}, asOf = todayISO()) {
  const factoryName = data.settings?.factoryName || 'SSM Infratech';
  const todayInsights = analyzeFactory(data, asOf, { fromDate: asOf, toDate: asOf });
  const playbook = buildCEOPlaybook(data, asOf);
  const mp = playbook.manpower;
  const allInsights = analyzeFactory(data, asOf);
  const g = allInsights.growth;
  const lines = [
    `*${factoryName} — Daily CEO Brief (${asOf})*`,
    `Gross bills (before tax): ${fmtINR(todayInsights.metrics.documentSales.grossBeforeTax)} | Credits: ${fmtINR(todayInsights.metrics.documentSales.creditsBeforeTax)} | Net: ${fmtINR(todayInsights.metrics.documentSales.netBeforeTax)}`,
    `Est. margin (today’s invoices, including linked returns): ${fmtINR(todayInsights.metrics.estimatedGrossMargin)}`,
    `Cash In: ${fmtINR(todayInsights.metrics.cashIn)} | Cash Out: ${fmtINR(todayInsights.metrics.cashOut)}`,
    `Customer dues: ${fmtINR(todayInsights.metrics.receivables)} | Pay suppliers: ${fmtINR(todayInsights.metrics.supplierDues)} | Pay contractors: ${fmtINR(todayInsights.metrics.contractorDues)} | Due back from suppliers: ${fmtINR(todayInsights.metrics.supplierRefundsDue)}`,
    `Yield: ${todayInsights.metrics.yieldPct}% | Reject: ${todayInsights.metrics.rejectionPct}%`,
  ];
  if (g.profitBridge.estNetOperating !== null) {
    lines.push(
      `Operating Profit (all-time est., after unlinked exp ${fmtINR(g.profitBridge.unlinkedExpenses)} & gross wages ${fmtINR(g.profitBridge.ownWages)}): ${fmtINR(g.profitBridge.estNetOperating)}` +
        (g.profitBridge.netMarginPct !== null ? ` (${g.profitBridge.netMarginPct}%)` : '')
    );
  }
  if (g.pressScale.rounds > 0) {
    lines.push(
      `Press Scale: ${g.pressScale.rounds} round(s), ${g.pressScale.totalHours}h` +
        (g.pressScale.avgSheetsPerRound !== null ? ` · ${g.pressScale.avgSheetsPerRound} sh/round` : '') +
        (g.pressScale.avgMinutesPerRound !== null ? ` · ${g.pressScale.avgMinutesPerRound} min/round` : '') +
        ` | Door ${g.pressScale.doorGoodQty} / Ply ${g.pressScale.plyGoodQty}`
    );
  }
  const burnAlerts = g.rawBurn.filter((r) => r.daysLeft !== null && r.daysLeft <= 14);
  if (burnAlerts.length) {
    lines.push(`Raw Low-Runway: ${burnAlerts.map((r) => `${r.name} ~${r.daysLeft}d (${r.stockQty} ${r.unit})`).join(', ')}`);
  }

  if (mp.latestDay) {
    lines.push(
      `Manpower (${mp.latestDay.date}): ${mp.latestDay.workerDays} worker-days, ${mp.latestDay.acceptedSheets} sheets` +
        (mp.latestDay.sheetsPerWorkerDay !== null ? ` (${mp.latestDay.sheetsPerWorkerDay}/worker-day)` : '')
    );
  }
  if (mp.productivityCoverage.incomplete) {
    lines.push(`Productivity coverage: ${mp.totalProdSheets30d} units in 30d; ${mp.matchedProdSheets30d} units matched to attendance by date. Match job hours before judging unmatched work.`);
  }
  if (mp.demandGap.status === 'SHORT_STAFF') {
    lines.push(
      `Capacity Alert: Demand ${mp.demandGap.totalDemand} vs ${mp.demandGap.weeklyCapacity}/wk (~${mp.demandGap.extraWorkerDaysNeeded} extra worker-days needed)`
    );
  }

  const top3 = playbook.rankedActions.slice(0, 3);
  if (top3.length) {
    lines.push('', '*Top Priorities:*');
    top3.forEach((item, idx) => {
      lines.push(`${idx + 1}. [${item.category}] ${item.title}${item.impactRs > 0 ? ` (${fmtINR(item.impactRs)})` : ''}`);
    });
  } else {
    lines.push('', 'No critical leaks or overdue items flagged today.');
  }
  return lines.join('\n');
}
