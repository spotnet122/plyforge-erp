const DAY = 86400000;
const dateMs = (d) => Date.parse(String(d || '').slice(0, 10) + 'T00:00:00Z');
const elapsed = (from, to) => (dateMs(to) - dateMs(from)) / DAY;
const dayAfter = (d, n) => new Date(dateMs(d) + n * DAY).toISOString().slice(0, 10);
const numeric = (n) => n !== null && n !== undefined && n !== '' && Number.isFinite(Number(n)) && Number(n) >= 0;
const positive = (n) => numeric(n) && Number(n) > 0;
const n = (x) => (numeric(x) ? Number(x) : 0);
// Planner is advisory only. Explicit zero is a valid capacity, but a blank field
// is unknown; fractional headcounts and impossible shifts must not create estimates.
export const CAPACITY_FIELDS = {
  workers: { min: 0, max: 100000, step: 1 },
  hours: { min: 0, max: 24, step: 'any' },
  unitsPerWorkerHour: { min: 0.000001, max: 1000000, step: 'any' },
  presses: { min: 0, max: 100000, step: 1 },
  pressHours: { min: 0, max: 24, step: 'any' },
  cycleMinutes: { min: 0.01, max: 1440, step: 'any' },
  unitsPerCycle: { min: 1, max: 1000000, step: 1 },
  plannedLossPct: { min: 0, max: 100, step: 'any' },
};
export const CAPACITY_MATERIAL_FIELDS = {
  available: { min: 0, max: 1000000000, step: 'any' },
  perUnit: { min: 0.000001, max: 1000000000, step: 'any' },
};
const blank = v => v === undefined || v === null || typeof v === 'string' && !v.trim();
function plannerValue(value, spec) {
  if (blank(value)) return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= spec.min && num <= spec.max && (spec.step !== 1 || Number.isSafeInteger(num)) ? num : null;
}
export function capacityPlan({ material = [], ...inputs } = {}) {
  const invalid = [], values = {};
  for (const [key, spec] of Object.entries(CAPACITY_FIELDS)) {
    values[key] = plannerValue(inputs[key], spec);
    if (!blank(inputs[key]) && values[key] === null) invalid.push(key);
  }
  const rowLimits = [];
  if (!Array.isArray(material)) invalid.push('material');
  else for (const [i, row] of material.entries()) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) { invalid.push('material'); continue; }
    const available = plannerValue(row.available,CAPACITY_MATERIAL_FIELDS.available);
    const perUnit = plannerValue(row.perUnit,CAPACITY_MATERIAL_FIELDS.perUnit);
    for (const [key,value] of [['available',available],['perUnit',perUnit]])
      if (!blank(row[key]) && value === null) invalid.push('material ' + (i+1) + ' ' + key);
    rowLimits.push(available === null || perUnit === null ? null : Math.floor(available/perUnit));
  }
  const safe = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const m = rowLimits.length && rowLimits.every(v=>v !== null) ? safe(Math.min(...rowLimits)) : null;
  const {workers,hours,unitsPerWorkerHour,presses,pressHours,cycleMinutes,unitsPerCycle,plannedLossPct} = values;
  const workforce = [workers,hours,unitsPerWorkerHour].every(v=>v !== null)
    ? safe(Math.floor(workers*hours*unitsPerWorkerHour)) : null;
  const press = [presses,pressHours,cycleMinutes,unitsPerCycle].every(v=>v !== null)
    ? safe(Math.floor(pressHours*60/cycleMinutes)*presses*unitsPerCycle) : null;
  const limits = {Material:m,Workforce:workforce,Press:press};
  const missing = Object.keys(limits).filter(k=>limits[k]===null);
  const gross = missing.length || invalid.length ? null : Math.min(...Object.values(limits));
  const bottlenecks = gross === null ? [] : Object.entries(limits).filter(([,v])=>v===gross).map(([k])=>k);
  const accepted = gross !== null && plannedLossPct !== null ? Math.floor(gross*(100-plannedLossPct)/100) : null;
  return {limits,missing,invalid,gross,bottlenecks,accepted};
}
export function dailyActual(data, day, productId) {
  const { accepted, reject, loggedRuns, cycles, pending } = productionOutput(data, day, productId);
  return { accepted, reject, loggedRuns, cycles, pending };
}

export function productionOutput(data, day, productId) {
  const match = (id) => !productId || id === productId;
  const jobs = data.contractJobs || [];
  const linkedJobs = new Set(jobs.filter((j) => Array.isArray(j.pressRuns) && j.pressRuns.length).map((j) => j.id));
  const goodJob = (j) => ['APPROVED', 'SETTLED'].includes(j.status);
  const pressRunIds = new Set(jobs.flatMap((j) => (j.pressRuns || []).map((r) => r.id)).filter(Boolean));
  let accepted = 0,
    reject = 0,
    loggedRuns = 0,
    cycles = 0,
    pending = 0;
  for (const batch of data.productionBatches || []) {
    if ((day && batch.date !== day) || linkedJobs.has(batch.jobId || batch.contractJobId) || pressRunIds.has(batch.pressRunId)) continue;
    if (match(batch.productId)) {
      accepted += n(batch.aGradeSheets);
      reject += n(batch.scrapSheets);
    }
    if (batch.bGradeProductId && match(batch.bGradeProductId)) accepted += n(batch.bGradeSheets);
  }
  const press = accepted;
  for (const j of jobs) {
    const runs = (j.pressRuns || []).filter((r) => (!day || (r.date || String(r.start || '').slice(0, 10)) === day) && match(r.productId));
    loggedRuns += runs.length;
    cycles += runs.reduce((a, r) => a + n(r.cycles), 0);
    if (day && (j.approvedOn || j.receivedOn || j.date) !== day) continue;
    for (const o of j.outputs || [])
      if (match(o.productId)) {
        if (goodJob(j)) {
          accepted += n(o.goodQty);
          reject += n(o.rejectedQty);
        } else pending += n(o.goodQty);
      }
  }
  return { accepted, press, contractor: accepted - press, reject, loggedRuns, cycles, pending };
}
export function factoryExceptions(data, day, { leadDays, bufferDays, quoteDays, creditDays } = {}) {
  const out = [];
  const add = (id, group, title, reason, action, owner, deadline = day, draft = '') =>
    out.push({ id, group, title, reason, action, owner, deadline, draft });
  const bills = (data.bills || []).filter((b) => b.status !== 'VOID');
  const invoiced = bills.filter((b) => ['GST', 'NON_GST'].includes(b.billType));
  const usage = (data.productionBatches || []).filter((b) => elapsed(b.date, day) >= 0 && elapsed(b.date, day) < 30);
  for (const raw of data.rawMaterials || []) {
    const open = (data.purchaseOrders || [])
      .filter((o) => !o.closedOn && o.status !== 'VOID')
      .flatMap((o) => o.items || [])
      .filter((i) => i.rawId === raw.id)
      .reduce((a, i) => a + Math.max(0, n(i.qty) - n(i.receivedQty)), 0);
    const used = usage.reduce(
      (a, b) => a + (b.materials || []).filter((m) => m.rawId === raw.id).reduce((sum, m) => sum + n(m.qty), 0),
      0
    );
    const jobUsed = (data.contractJobs || [])
      .filter(
        (j) =>
          ['APPROVED', 'SETTLED'].includes(j.status) &&
          elapsed(j.receivedOn || j.date, day) >= 0 &&
          elapsed(j.receivedOn || j.date, day) < 30
      )
      .flatMap((j) => j.rawReturns || [])
      .filter((m) => m.rawId === raw.id)
      .reduce((a, m) => a + n(m.usedQty) + n(m.wasteQty), 0);
    const consumption = used + jobUsed > 0 ? (used + jobUsed) / 30 : null;
    const threshold =
      consumption && positive(leadDays) && numeric(bufferDays)
        ? Math.max(n(raw.minQty), consumption * (n(leadDays) + n(bufferDays)))
        : n(raw.minQty);
    if (threshold > 0 && n(raw.stockQty) <= threshold)
      add(
        'raw-' + raw.id,
        'Purchase',
        raw.name + ' needs stock review',
        n(raw.stockQty) +
          ' ' +
          raw.unit +
          ' on hand; ' +
          open +
          ' on open POs (not counted as available); trigger ' +
          Math.ceil(threshold) +
          (consumption ? ' based on recorded usage/minimum.' : ' from the stock minimum; usage unavailable.'),
        'Verify dry usable stock and supplier ETA before drafting a PO.',
        'Purchase lead'
      );
  }
  for (const j of data.contractJobs || [])
    if ((j.status === 'ISSUED' && elapsed(j.date, day) >= 1) || j.status === 'RECEIVED')
      add(
        'job-' + j.id,
        'Production',
        j.number + ' needs ' + (j.status === 'RECEIVED' ? 'QC approval' : 'a production check'),
        j.status === 'RECEIVED'
          ? 'Output was received but not posted as saleable stock.'
          : 'Material is under the same-site contractor’s custody.',
        'Review runs, quantities, returns and reject reasons.',
        'Floor supervisor'
      );
  for (const b of bills.filter((b) => b.billType === 'QUOTE')) {
    const converted = invoiced.some(
      (i) =>
        i.quoteId === b.id ||
        i.quoteBillId === b.id ||
        i.sourceQuoteId === b.id ||
        (i.partyId === b.partyId && dateMs(i.date) >= dateMs(b.date))
    );
    if (
      !converted &&
      !['CONVERTED', 'REJECTED', 'CLOSED'].includes(b.status) &&
      positive(quoteDays) &&
      elapsed(b.date, day) >= n(quoteDays)
    )
      add(
        'quote-' + b.id,
        'Sales',
        'Unanswered quote ' + b.billNumber,
        b.partyName + ' has no newer recorded sale.',
        'Check latest response; prepare a follow-up for approval.',
        'Sales lead',
        day,
        'Hello ' +
          b.partyName +
          ', checking whether you would like to proceed with our quote ' +
          b.billNumber +
          '. Please let us know if sizes or delivery requirements have changed.'
      );
  }
  for (const b of invoiced) {
    const credited = (data.creditNotes || [])
      .filter((c) => c.origBillNumber === b.billNumber && c.status !== 'VOID')
      .reduce((a, c) => a + n(c.grandTotal), 0);
    const due = n(b.grandTotal) - n(b.paidAmount) - credited;
    const deadline =
      b.dueDate || (positive(creditDays) && Number.isFinite(dateMs(b.date)) ? dayAfter(b.date, n(creditDays)) : null);
    if (due > 0 && deadline && elapsed(deadline, day) > 0)
      add(
        'due-' + b.id,
        'Collections',
        'Review payment ' + b.billNumber,
        'Invoice balance ₹' +
          due.toFixed(2) +
          '; ' +
          (b.dueDate ? 'recorded due date ' : 'review date based on entered terms ') +
          deadline +
          '.',
        'Reconcile receipts and credits before contacting.',
        'Accounts',
        day,
        'Hello ' +
          b.partyName +
          ', could you confirm the payment status of invoice ' +
          b.billNumber +
          '? Please share the reference if payment has already been made.'
      );
  }
  for (const p of data.parties || []) {
    const dates = [
      ...new Set(invoiced.filter((b) => b.partyId === p.id && dateMs(b.date) <= dateMs(day)).map((b) => b.date)),
    ].sort();
    if (dates.length < 3) continue;
    const intervals = dates
      .slice(1)
      .map((d, i) => elapsed(dates[i], d))
      .filter((x) => x > 0)
      .sort((a, b) => a - b);
    const typical = intervals[Math.floor(intervals.length / 2)];
    const last = dates.at(-1);
    if (typical && elapsed(last, day) >= Math.ceil(typical * 1.5))
      add(
        'repeat-' + p.id,
        'Sales',
        'Repeat order check: ' + p.name,
        'Last invoiced ' + last + '; usual gap around ' + typical + ' days.',
        'Confirm customer interest before reserving production.',
        'Sales lead',
        day,
        'Hello ' +
          p.name +
          ', are any plywood or door requirements coming up? If so, please share the size, grade and quantity so we can plan availability.'
      );
  }
  return out;
}
