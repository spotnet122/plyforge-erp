// Domain constants & precise math utilities for Plywood Manufacturing & Dispatch

export const SHEET_SIZES = [
  { id: '8x4', label: '8×4 ft', lengthFt: 8, widthFt: 4, sqft: 32 },
  { id: '7x4', label: '7×4 ft', lengthFt: 7, widthFt: 4, sqft: 28 },
  { id: '6x4', label: '6×4 ft', lengthFt: 6, widthFt: 4, sqft: 24 },
  { id: '8x3', label: '8×3 ft', lengthFt: 8, widthFt: 3, sqft: 24 },
  { id: '7x3', label: '7×3 ft', lengthFt: 7, widthFt: 3, sqft: 21 },
  { id: '6x3', label: '6×3 ft', lengthFt: 6, widthFt: 3, sqft: 18 },
];

export const THICKNESS_LIST = ['4mm', '6mm', '9mm', '12mm', '16mm', '18mm', '19mm', '25mm', '30mm'];

export const PLYWOOD_GRADES = [
  { id: 'BWP-710', label: 'BWP 710 Marine', badgeBg: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: 'bg-emerald-500' },
  { id: 'BWR', label: 'BWR Water Resistant', badgeBg: 'bg-sky-100 text-sky-800 border-sky-300', dot: 'bg-sky-500' },
  { id: 'MR-COM', label: 'MR Commercial', badgeBg: 'bg-amber-100 text-amber-900 border-amber-300', dot: 'bg-amber-500' },
  { id: 'BLOCKBOARD', label: 'Pine Blockboard', badgeBg: 'bg-violet-100 text-violet-800 border-violet-300', dot: 'bg-violet-500' },
  { id:'DOOR',label:'Doors',badgeBg:'bg-amber-100 text-amber-900',dot:'bg-amber-500' },
  { id: 'FLUSH-DOOR', label: 'Flush Door', badgeBg: 'bg-rose-100 text-rose-800 border-rose-300', dot: 'bg-rose-500' },
];

export const GRADE_MAP = Object.fromEntries(PLYWOOD_GRADES.map((g) => [g.id, g]));

export function getSizeSqFt(sizeId, customSqFt) {
  const found = SHEET_SIZES.find((s) => s.id === sizeId);
  if (found) return found.sqft;
  const parsed = String(sizeId || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)/);
  if (parsed) return Number(parsed[1]) * Number(parsed[2]);
  return Math.max(1, Number(customSqFt || 32));
}

export function calcItemTotals({ sheets, sqftPerSheet, ratePerSqFt, discountPct = 0 }) {
  const qty = Math.max(0, Number(sheets || 0));
  const areaEach = Math.max(0.1, Number(sqftPerSheet || 32));
  const totalSqFt = round2(qty * areaEach);
  const rate = Math.max(0, Number(ratePerSqFt || 0));
  const gross = round2(totalSqFt * rate);
  const discRate = Math.min(100, Math.max(0, Number(discountPct || 0)));
  const discountAmt = round2((gross * discRate) / 100);
  const taxable = round2(gross - discountAmt);
  return { qty, totalSqFt, gross, discountAmt, taxable, effectiveSheetRate: qty > 0 ? round2(taxable / qty) : round2(areaEach * rate) };
}

export function calcBillTotals({
  items = [],
  billType = 'GST', // 'GST' | 'NON_GST'
  gstRate = 18,
  taxMode = 'INTRA', // 'INTRA' (CGST + SGST) | 'INTER' (IGST)
  loadingCharges = 0,
  freightCharges = 0,
}) {
  const subTaxable = round2(items.reduce((acc, it) => acc + Number(it.taxable || 0), 0));
  const extraCharges = round2(Math.max(0, Number(loadingCharges || 0)) + Math.max(0, Number(freightCharges || 0)));
  const taxBase = round2(subTaxable + extraCharges);

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (billType === 'GST') {
    const totalTax = round2((taxBase * Number(gstRate || 0)) / 100);
    if (taxMode === 'INTER') {
      igst = totalTax;
    } else {
      cgst = round2(totalTax / 2);
      sgst = round2(totalTax - cgst);
    }
  }

  const totalTaxAmt = round2(cgst + sgst + igst);
  const exactTotal = round2(taxBase + totalTaxAmt);
  const grandTotal = Math.round(exactTotal);
  const roundOff = round2(grandTotal - exactTotal);
  const totalSheets = items.reduce((acc, it) => acc + Number(it.qty || 0), 0);
  const totalSqFt = round2(items.reduce((acc, it) => acc + Number(it.totalSqFt || 0), 0));

  return {
    subTaxable,
    extraCharges,
    taxBase,
    cgst,
    sgst,
    igst,
    totalTaxAmt,
    roundOff,
    grandTotal,
    totalSheets,
    totalSqFt,
  };
}

export function round2(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Math.sign(num) * Number.EPSILON) * 100) / 100;
}

export function fmtINR(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function todayISO() {
 return new Date(Date.now()+19800000).toISOString().slice(0,10);
}

export function currentMonthISO() {
  return todayISO().slice(0, 7);
}

export function exportRowsToCSV(filename, headers, rows) {
  const esc = value => {
 const v=typeof value==='string' && /^[\s]*[=+@-]/.test(value)?"'"+value:value
 return `"${String(v ?? '').replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
