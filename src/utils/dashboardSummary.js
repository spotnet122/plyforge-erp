import { productionOutput } from './factoryCEO.js';
import { documentSales, supplierBalances } from './finance.js';
import { todayISO } from './plywoodMath.js';

// Only fields actually rendered by Home are selected. Keep this pure so the
// staged Worker response and the normal complete-state view share calculations.
export function summarizeDashboard(data, role, today = todayISO(), { reorderLimit = Infinity } = {}) {
  const commercial = role === 'OWNER';
  const bills = data.bills || [];
  const credits = data.creditNotes || [];
  const products = data.finishedProducts || [];
  const validBills = bills.filter(b => b.status !== 'VOID');
  const gstBills = validBills.filter(b => b.billType === 'GST');
  const nonGstBills = validBills.filter(b => b.billType === 'NON_GST');
  const activeEmps = (data.employees || []).filter(e => e.active !== false);
  const todayOutput = productionOutput(data, today);
  const allOutput = productionOutput(data);
  const lowRaw = (data.rawMaterials || []).filter(r => Number(r.stockQty) <= Number(r.minQty));
  const lowFinished = products.filter(p => Number(p.sheetStock) <= Number(p.minStock));
  const text = value => String(value ?? '');
  const num = value => Number(value || 0);

  const stats = {
    gstCount: gstBills.length,
    nonGstCount: nonGstBills.length,
    totalSheets: products.reduce((a,p) => a + num(p.sheetStock), 0),
    totalSqFt: products.reduce((a,p) => a + num(p.sheetStock) * Number(p.sqftPerSheet || 32), 0),
    todayOutput: { accepted: todayOutput.accepted, contractor: todayOutput.contractor },
    allOutput: { accepted: allOutput.accepted },
    activeEmpCount: activeEmps.length,
    presentToday: activeEmps.filter(e => ['P','HD'].includes(data.attendance?.[`${e.id}__${today}`]?.status)).length,
    lowRaw: lowRaw.slice(0,reorderLimit).map(r => ({ id:text(r.id), name:text(r.name), stockQty:num(r.stockQty), unit:text(r.unit) })),
    lowFinished: lowFinished.slice(0,reorderLimit).map(p => ({ id:text(p.id), name:text(p.name), thickness:text(p.thickness), sheetStock:num(p.sheetStock) })),
    lowRawCount: lowRaw.length,
    lowFinishedCount: lowFinished.length,
  };

  if (commercial) {
    const notesByBill = new Map();
    for (const c of credits) if (c.status !== 'VOID') {
      const v = notesByBill.get(c.origBillNumber) || { grandTotal:0, totalTaxAmt:0 };
      v.grandTotal += num(c.grandTotal);
      v.totalTaxAmt += num(c.totalTaxAmt);
      notesByBill.set(c.origBillNumber,v);
    }
    const gross = (list,key) => list.reduce((a,b) => a + num(b[key]) - num(notesByBill.get(b.billNumber)?.[key]),0);
    const billing = documentSales(bills, credits);
    const supplierPosition = supplierBalances(data.suppliers);
    Object.assign(stats,{
      totalSales: billing.net,
      billing: { gross: billing.gross, credits: billing.credits, net: billing.net },
      gstSales: gross(gstBills,'grandTotal'),
      nonGstSales: gross(nonGstBills,'grandTotal'),
      totalGstCollected: gross(gstBills,'totalTaxAmt'),
      stockValuation: products.reduce((a,p) => a + num(p.sheetStock)*Number(p.sqftPerSheet || 32)*num(p.prodCostPerSqFt),0),
      totalReceivable: (data.parties || []).reduce((a,p) => a + num(p.balance),0),
      totalSupplierPayable: supplierPosition.payable,
      totalSupplierRefundDue: supplierPosition.receivable,
      totalAdvances: activeEmps.reduce((a,e) => a + num(e.advanceBalance),0),
      totalExpenses: (data.expenses || []).filter(e => e.status !== 'VOID').reduce((a,e) => a + num(e.amount),0),
    });
  }

  return {
    today,
    stats,
    recentBills: bills.slice(0,5).map(b => ({
      id:text(b.id), billNumber:text(b.billNumber), partyName:text(b.partyName),
      billType:text(b.billType), status:text(b.status),
      ...(commercial ? { grandTotal:num(b.grandTotal) } : { sheetQty:(b.items || []).reduce((s,i) => s + num(i.qty),0) }),
    })),
    recentJobs: (data.contractJobs || []).slice(0,5).map(j => ({
      id:text(j.id), number:text(j.number), contractorName:text(j.contractorName), date:text(j.date), status:text(j.status),
      okQty:(j.outputs || []).reduce((s,o) => s + num(o.goodQty),0),
      materialCount:(j.materials || []).length,
    })),
  };
}
