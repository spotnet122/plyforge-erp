import { round2 } from './plywoodMath.js';

const total = (rows, key) => round2(rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0));

/** Keep approved work, payments and adjustments distinct. The recorded
 * contractor balance is net of direct payments, but not advances/deductions. */
export function contractorAccountSummary(data, contractor) {
  const jobs = (data.contractJobs || []).filter((j) => j.contractorId === contractor.id && ['APPROVED','SETTLED'].includes(j.status));
  const adjustments = (data.contractorAdvances || []).filter((entry) => entry.contractorId === contractor.id);
  const approved = total(jobs, 'charge');
  const paid = total(jobs, 'paidAmount');
  const advances = total(adjustments.filter((a) => a.type === 'ADVANCE'), 'amount');
  const deductions = total(adjustments.filter((a) => a.type === 'DEDUCTION'), 'amount');
  const beforeAdjustments = Number(contractor.balance || 0);
  return {
    approved, paid, advances, deductions,
    openingDifference: round2(beforeAdjustments - approved + paid),
    net: round2(beforeAdjustments - total(adjustments, 'amount')),
    unallocated: total(adjustments.filter((a) => !a.jobId), 'amount'),
  };
}

/** Returns a non-negative lot balance before drying; supplier returns must not dry twice. */
export function undriedReceiptQty(data, lot) {
  return Math.max(0, round2(Number(lot.qty || 0) - total((data.purchaseReturns || []).filter((r) => r.purchaseId === lot.id && r.status !== 'VOID'), 'qty')));
}

export function correctionState(correction) {
  const difference = round2(Number(correction.estimatedDifference || 0));
  const status = correction.settlement?.kind || correction.settlementStatus;
  if (status === 'SETTLED' || status === 'PAID') {
    return { difference, label: difference > 0 ? 'Paid' : 'Recovered / adjusted', pending: false };
  }
  if (!difference || status === 'NO_DIFFERENCE') return { difference, label: 'No amount due', pending: false };
  if (status === 'RECOVERED') return { difference, label: 'Recovered', pending: false };
  if (status === 'ADJUSTED') return { difference, label: 'Adjusted (noncash)', pending: false };
  return { difference, label: difference > 0 ? 'Pending payment to worker' : 'Pending recovery / adjustment', pending: true };
}
