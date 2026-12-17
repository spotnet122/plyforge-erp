const money = n => Math.round((Number(n) || 0) * 100);
const sum = (list, field) => (list || []).reduce((a,x)=>a+money(x[field]),0);

export function contractorSettlement(state, job) {
  const entries = (state.contractorAdvances || []).filter(x => x.contractorId === job.contractorId);
  const applied = sum(entries.filter(x => x.jobId === job.id), 'amount');
  const contractor = (state.contractors || []).find(x => x.id === job.contractorId);
  const charge = money(job.charge), paid = money(job.paidAmount);
  const net = charge - paid - applied;
  const account = money(contractor?.balance) - sum(entries, 'amount');
  return { applied:applied/100, net:net/100, account:account/100, payable:Math.max(0,Math.min(net,account))/100 };
}

export async function sendPublicInquiry(client, form) {
  let result;
  try { result = await client.submitPublicInquiry(form); }
  catch (error) {
    if (error?.status === 400) throw error;
    throw new Error('Could not send your inquiry. Your details are still here. Please try again.');
  }
  if (typeof result?.inquiry?.number !== 'string' || !result.inquiry.number.trim()) {
    throw new Error('The server did not confirm receipt. Please try again.');
  }
  return result.inquiry;
}

export function commercialPrintDocument(source, type) {
  if (type !== 'PROFORMA' && type !== 'ORDER_SLIP') throw new Error('Unsupported print document.');
  if (!source?.items?.length) throw new Error('This document has no items.');
  return {
    ...source, billType:type,
    billNumber:type==='ORDER_SLIP' ? source.orderNumber : source.billNumber,
    paidAmount:0,
  };
}

export function validateNewContractorPayments(previous, next) {
  const oldIds = new Set((previous.contractorPayments || []).map(x => x.id));
  const groups = new Map();
  for (const entry of next.contractorPayments || []) {
    if (oldIds.has(entry.id)) continue;
    const amount = Number(entry.amount);
    if (!Number.isFinite(amount) || amount <= 0 || money(amount)/100 !== amount) throw new Error('Invalid contractor payment amount.');
    const job = (next.contractJobs || []).find(x => x.id === entry.jobId && x.contractorId === entry.contractorId);
    if (!job || !['APPROVED','SETTLED'].includes(job.status)) throw new Error('A contractor payment must belong to an approved job.');
    groups.set(job.id,(groups.get(job.id)||0)+money(amount));
  }
  for (const [id, amount] of groups) {
    const before=(previous.contractJobs || []).find(x=>x.id===id);
    const job=next.contractJobs.find(x=>x.id===id);
    const end=contractorSettlement(next,job);
    if (money(job.paidAmount)-money(before?.paidAmount)!==amount || end.net<0 || end.account<0)
      throw new Error('Contractor payment exceeds the payable balance after adjustments.');
  }
}
