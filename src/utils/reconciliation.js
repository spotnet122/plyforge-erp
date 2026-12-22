import { round2, todayISO } from './plywoodMath.js';
import { validateMovementDate } from './dispatch.js';

// Dates in the payroll ledger are IST business days. Never infer a paid shift from a free-text label.
export function payWindow(emp, end, month) {
  if (emp.payType === 'MONTHLY')
    return { from: month + '-01', to: new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10) };
  return { from: new Date(Date.parse(end) - 6 * 86400000).toISOString().slice(0, 10), to: end };
}
export function paidShift(data, empId, date) {
  return (data.salaryPayouts || []).some((p) => {
    if (p.empId !== empId) return false;
    if (Array.isArray(p.shifts)) return p.shifts.some((s) => s.date === date);
    // Old slips were based on a whole month, even when labelled weekly.
    const month = p.periodLabel?.match(/\d{4}-\d{2}/)?.[0] || p.date?.slice(0, 7);
    return month === date.slice(0, 7) && date <= p.date;
  });
}
export function wages(data, emp, from, to) {
  const shifts = [];
  for (const [key, a] of Object.entries(data.attendance || {})) {
    const date = key.slice(-10);
    if (
      key !== emp.id + '__' + date ||
      date < from ||
      date > to ||
      !['P', 'HD'].includes(a.status) ||
      paidShift(data, emp.id, date)
    )
      continue;
    shifts.push({ date, status: a.status, otHours: Number(a.otHours || 0) });
  }
  shifts.sort((a, b) => a.date.localeCompare(b.date));
  const days = shifts.reduce((s, x) => s + (x.status === 'P' ? 1 : 0.5), 0);
  const otHours = round2(shifts.reduce((s, x) => s + x.otHours, 0));
  const gross = Math.round((emp.basePay * days) / (emp.payType === 'MONTHLY' ? 30 : 1)) + Math.round(otHours * emp.otRatePerHr);
  return { days, otHours, gross, shifts };
}
export function checkedWages(data, emp, from, to) {
  if (!from || !to) throw Error('Reopen Payroll to select unpaid attendance and a dated period.');
  validateMovementDate(from, '2000-01-01');
  const w = payWindow(emp, to, from.slice(0, 7));
  if (from !== w.from || to !== w.to || to < from || from > todayISO()) throw Error('Choose one valid payroll period.');
  if (emp.payType !== 'MONTHLY') validateMovementDate(to, from);
  const result = wages(data, emp, from, to);
  if (!result.shifts.length) throw Error('No unpaid attendance in this period. Check prior slips.');
  return result;
}
// Attribute usable returns to the issued dry lots, in allocation order, never above their issued amount.
export function restoreLots(bills, materials, accounting, previous = []) {
  const credit = new Map();
  for (const m of materials) {
    let before = Number(previous.find((x) => x.rawId === m.rawId)?.returnedQty || 0);
    let after = Number(accounting.find((x) => x.rawId === m.rawId)?.returnedQty || 0);
    for (const l of m.lotAllocations || []) {
      const value = Math.min(l.qty, after) - Math.min(l.qty, before);
      if (value > 0) credit.set(l.lotId, round2(value));
      after = Math.max(0, after - l.qty);
      before = Math.max(0, before - l.qty);
    }
  }
  return bills.map((b) => {
    if (!credit.has(b.id)) return b;
    const remainingQty = round2(b.drying.remainingQty + credit.get(b.id));
    if (remainingQty > b.drying.dryQty) throw Error('Check the drying lot return balance.');
    return { ...b, drying: { ...b.drying, remainingQty } };
  });
}
export function productKey(p) {
  return [p.name, p.grade, p.thickness, p.sizeId, p.doorType, p.frame, p.filling, p.face, p.finish, p.design]
    .map((v) =>
      String(v || '')
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/×/g, 'x')
        .toLowerCase()
    )
    .join('|');
}
export function businessDay(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) throw Error('Enter a dated press time.');
  const t = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : value + '+05:30');
  if (!Number.isFinite(t)) throw Error('Invalid press time.');
  return new Date(t + 19800000).toISOString().slice(0, 10);
}
