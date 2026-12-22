import React, { useState } from 'react';
import { X, Printer, EyeOff, Eye, Truck, FileText, Receipt } from 'lucide-react';
import { fmtINR } from '../utils/plywoodMath';
import { resolveInvoiceIssuer, missingInvoiceIssuerFields, invoiceItemUnit, invoiceQuantityUnit, invoiceDescription, invoiceCreditSummary } from '../utils/invoicePrint.js';

export default function PrintBillModal({ bill, settings, creditNotes = [], onClose }) {
  const [hideRatesForLoader, setHideRatesForLoader] = useState(false);
  const [printFormat, setPrintFormat] = useState('A4'); // 'A4' | 'THERMAL'

  if (!bill) return null;
  const isGst = bill.billType === 'GST';
  const isProforma = bill.billType === 'PROFORMA';
  const isOrderSlip = bill.billType === 'ORDER_SLIP';
  const isQuote = bill.billType === 'QUOTE' || isProforma || isOrderSlip;
  const isCreditNote = bill.billType === 'CREDIT_NOTE';
  const cancelled = bill.status === 'VOID';
  const taxDoc = isGst || (isCreditNote && bill.origBillType === 'GST');
  const { issuer, isLegacyIssuer } = resolveInvoiceIssuer(bill, settings);
  const missingFields = missingInvoiceIssuerFields(issuer, taxDoc);
  const credit = invoiceCreditSummary(bill, creditNotes);
  const items = bill.items || [];
  const quantityUnit = invoiceQuantityUnit(items);
  const totalQty = items.reduce((a, b) => a + Number(b.qty || 0), 0);
  const printWarnings = [
    isLegacyIssuer && 'Original issuer details were not stored with this document. The current profile is shown for reference only; verify against the original.',
    missingFields.length > 0 && `Incomplete invoice profile: ${missingFields.join(', ')}. Verify these details before use.`,
  ].filter(Boolean);
  const showPrices = !(hideRatesForLoader && !isGst && !isCreditNote);
  const due = cancelled ? 0 : bill.adjustedDue ?? Math.max(0, Number(bill.grandTotal || 0) - Number(bill.paidAmount || 0) - credit.creditTotal);

  const docTitle = cancelled
    ? 'CANCELLED · record copy'
    : isProforma
      ? 'Proforma Invoice — Not a Tax Invoice'
      : isOrderSlip
        ? 'Sales Order Slip — Not a Tax Invoice'
        : isCreditNote
          ? 'Sales Return / Credit Note'
          : isQuote
            ? 'Price Quotation / Estimate'
            : isGst
              ? 'Tax Invoice (GST)'
              : hideRatesForLoader
                ? 'Factory Gate / Truck Loading Slip'
                : 'Non-GST Bill';

  return (
    <div className="print-preview fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:p-0 print:bg-white">
      <div
        className={`bg-white text-zinc-900 w-full ${printFormat === 'THERMAL' ? 'max-w-[360px]' : 'max-w-3xl'} rounded-2xl shadow-2xl overflow-hidden my-auto print-only-sheet`}
      >
        {/* Controls Bar */}
        <div className="no-print bg-zinc-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold">
            <FileText className="w-4 h-4 text-amber-400" />
            <span className="font-mono px-2 py-0.5 rounded bg-white/10 text-amber-300">{bill.billNumber}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {/* A4 vs 80mm Thermal Switch */}
            <div className="flex rounded-lg bg-white/10 p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setPrintFormat('A4')}
                className={`px-2 py-1 rounded-md cursor-pointer ${printFormat === 'A4' ? 'bg-amber-400 text-zinc-950' : 'text-white/80'}`}
              >
                A4 Laser
              </button>
              <button
                type="button"
                onClick={() => setPrintFormat('THERMAL')}
                className={`px-2 py-1 rounded-md cursor-pointer ${printFormat === 'THERMAL' ? 'bg-amber-400 text-zinc-950' : 'text-white/80'}`}
              >
                80mm Gate Pass
              </button>
            </div>

            {!isGst && !isCreditNote && (
              <button
                type="button"
                onClick={() => setHideRatesForLoader((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30 flex items-center gap-1 cursor-pointer"
              >
                {hideRatesForLoader ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{hideRatesForLoader ? 'Show ₹' : 'Hide ₹'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (printWarnings.length && !window.confirm(printWarnings.join('\n') + '\n\nPrint this record copy anyway?')) return;
                const prev = document.title;
                document.title = bill.billNumber || 'Document';
                window.print();
                window.setTimeout(() => {
                  document.title = prev;
                }, 500);
              }}
              className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </button>
            <button aria-label="Close" type="button" onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {printWarnings.length > 0 && (
          <div role="alert" className="mx-3 mt-3 p-2.5 rounded-lg border border-amber-500 bg-amber-50 text-amber-950 text-[11px] space-y-1">
            {printWarnings.map((warning) => <p key={warning}>{warning}</p>)}
          </div>
        )}
        {cancelled && (
          <>
            <div className="cancel-watermark" aria-label="Cancelled">
              CANCELLED
            </div>
            <p className="p-3 text-red-800 border-2 border-red-800 font-bold">
              CANCELLED • {bill.voidedOn || 'Legacy record'} • {bill.voidedBy || 'Staff'} • {bill.voidReason || 'Original reason unavailable'}
            </p>
          </>
        )}
        {printFormat === 'THERMAL' ? (
          <div className="print-body p-4 font-mono text-[11px] space-y-2.5 text-zinc-950">
            <div className="text-center border-b border-dashed border-zinc-400 pb-2">
              <div className="font-black text-xs uppercase">{issuer.factoryName}</div>
              <div className="text-[10px] text-zinc-600">Ph: {issuer.phone}</div>
              <div className="mt-1 inline-block px-2 py-0.5 bg-zinc-900 text-white text-[9px] font-bold uppercase">{docTitle}</div>
            </div>

            <div className="space-y-0.5 text-[10px] border-b border-dashed border-zinc-400 pb-2">
              <div className="flex justify-between">
                <span>Doc No:</span>
                <strong>{bill.billNumber}</strong>
              </div>
              <div className="flex justify-between">
                <span>Date:</span>
                <span>{bill.date}</span>
              </div>
              <div className="flex justify-between">
                <span>Party:</span>
                <strong className="truncate max-w-[180px]">{bill.partyName}</strong>
              </div>
              <div className="flex justify-between">
                <span>Vehicle:</span>
                <strong>{bill.vehicleNo || 'Self / Tempo'}</strong>
              </div>
              <div className="flex justify-between">
                <span>LR No:</span>
                <span>{bill.lrNumber || '-'}</span>
              </div>
            </div>

            <div className="space-y-1 border-b border-dashed border-zinc-400 pb-2">
              <div className="flex justify-between font-bold text-[10px]">
                <span>{invoiceDescription(items).replace(' Description & Size', ' ITEM')}</span>
                <span>QTY {showPrices ? '/ AMT' : ''}</span>
              </div>
              {(bill.items || []).map((it, idx) => (
                <div key={idx} className="text-[10px]">
                  <div className="font-bold">
                    {idx + 1}. {it.name} {it.skuCode} {taxDoc && it.hsnCode ? 'HSN ' + it.hsnCode : ''} ({String(it.sizeId || '').replace('x', '×')})
                  </div>
                  <div className="flex justify-between text-zinc-700">
                    <span>
                      {it.qty} {invoiceItemUnit(it)}{Number(it.qty) === 1 ? '' : 's'} × {it.sqftPerSheet}sf = {it.totalSqFt}sf
                    </span>
                    {showPrices && <strong>{fmtINR(it.taxable)}</strong>}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between font-black text-xs">
              <span>TOTAL {quantityUnit.toUpperCase()}{totalQty === 1 ? '' : 'S'}: {totalQty}</span>
              {showPrices && <span>{fmtINR(bill.grandTotal)}</span>}
            </div>
            {showPrices && (!isQuote) && (
              <div className="space-y-1 border-t border-dashed border-zinc-400 pt-2 text-[10px]">
                {!isCreditNote && <>
                  <div className="flex justify-between"><span>Receipts paid (before refunds):</span><strong>{fmtINR(bill.paidAmount)}</strong></div>
                  <div className="flex justify-between"><span>Current balance due:</span><strong>{fmtINR(due)}</strong></div>
                </>}
                <CreditDetails credit={credit} />
              </div>
            )}

            <div className="pt-5 flex justify-between text-[9px] text-zinc-600 border-t border-dashed border-zinc-300">
              <span>Gatekeeper</span>
              <span>Driver / Receiver</span>
            </div>
          </div>
        ) : (
          /* ==================== A4 LASER FULL DOCUMENT VIEW ==================== */
          <div className="print-body p-6 sm:p-8 space-y-5 text-xs">
            <div
              className={`p-4 rounded-xl border-2 flex flex-col sm:flex-row justify-between gap-4 ${
                isCreditNote
                  ? 'border-rose-600 bg-rose-50/40'
                  : isQuote
                    ? 'border-teal-600 bg-teal-50/40'
                    : isGst
                      ? 'border-indigo-700 bg-indigo-50/40'
                      : 'border-amber-600 bg-amber-50/50'
              }`}
            >
              <div>
                <span
                  className={`inline-block text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full mb-1.5 ${
                    isCreditNote
                      ? 'bg-rose-600 text-white'
                      : isQuote
                        ? 'bg-teal-600 text-white'
                        : isGst
                          ? 'bg-indigo-700 text-white'
                          : 'bg-amber-600 text-white'
                  }`}
                >
                  {docTitle}
                </span>
                <h1 className="text-lg sm:text-xl font-black text-zinc-950">{issuer.factoryName}</h1>
                <p className="text-[11px] text-zinc-600 max-w-md">{issuer.address}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-[11px] font-semibold text-zinc-800">
                  <span>Ph: {issuer.phone}</span>
                  {taxDoc && (
                    <span>
                      GSTIN: <strong className="font-mono">{issuer.gstin}</strong>
                    </span>
                  )}
                  <span>State: {issuer.stateCode}</span>
                </div>
              </div>

              <div className="sm:text-right space-y-1 shrink-0">
                <div className="text-[11px] text-zinc-500 uppercase font-bold">Document No.</div>
                <div className="text-base font-black font-mono text-zinc-950">{bill.billNumber}</div>
                <div className="text-[11px] text-zinc-700 font-semibold">Date: {bill.date}</div>
                {isOrderSlip && bill.deliveryDate && <div className="text-[11px] text-zinc-700 font-semibold">Promised delivery: {bill.deliveryDate}</div>}
                {bill.origBillNumber && <div className="text-[11px] text-rose-700 font-bold">Against Bill: {bill.origBillNumber}</div>}
                {taxDoc && (
                  <div className="text-[11px] text-indigo-800 font-bold">
                    HSN: {[...new Set((bill.items || []).map((i) => i.hsnCode || bill.hsnCode || issuer.hsnCode).filter(Boolean))].join(', ')}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-zinc-300 bg-zinc-50/50">
                <div className="text-[10px] font-bold uppercase text-zinc-500 mb-1">Party Details</div>
                <div className="font-black text-sm text-zinc-950">{bill.partyName}</div>
                <div className="text-zinc-600">{bill.partyCity || 'Local Dispatch'}</div>
                {taxDoc && <div className="text-[11px] font-mono font-bold text-zinc-800 mt-1">Buyer GSTIN: {bill.partyGstin || 'Unregistered / B2C'}</div>}
              </div>

              <div className="p-3 rounded-xl border border-zinc-300 bg-zinc-50/50">
                <div className="text-[10px] font-bold uppercase text-zinc-500 mb-1 flex items-center gap-1">
                  <Truck className="w-3 h-3" /> {isCreditNote ? 'Return Reason' : 'Transport & Dispatch'}
                </div>
                {isCreditNote ? (
                  <div className="font-bold text-rose-700">{bill.reason || 'Damaged / Size Return'}</div>
                ) : (
                  <div className="grid grid-cols-2 gap-y-1 text-[11px]">
                    <span className="text-zinc-500">Vehicle No:</span>
                    <span className="font-mono font-bold text-zinc-900">{bill.vehicleNo || 'Self / Tempo'}</span>
                    <span className="text-zinc-500">LR / Bilty No:</span>
                    <span className="font-mono font-semibold text-zinc-900">{bill.lrNumber || '—'}</span>
                    {isGst && (
                      <>
                        <span className="text-zinc-500">E-Way Bill:</span>
                        <span className="font-mono font-semibold text-zinc-900">{bill.ewayBill || '—'}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="border border-zinc-300 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-900 text-white text-[10px] uppercase tracking-wider">
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">{invoiceDescription(items)}</th>
                    <th className="py-2 px-3 text-right">{quantityUnit === 'Piece' ? 'Qty' : `${quantityUnit}s`}</th>
                    <th className="py-2 px-3 text-right">Sq.Ft</th>
                    {showPrices && (
                      <>
                        <th className="py-2 px-3 text-right">Rate/Sq.Ft</th>
                        <th className="py-2 px-3 text-right">Disc %</th>
                        <th className="py-2 px-3 text-right">Amount (₹)</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 text-[11px]">
                  {(bill.items || []).map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 text-zinc-500">{idx + 1}</td>
                      <td className="py-2 px-3">
                        <div className="font-bold text-zinc-950">
                          {it.name}
                          <small className="block">
                            {it.skuCode} {taxDoc && it.hsnCode ? 'HSN ' + it.hsnCode : ''}
                          </small>
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          Size: {String(it.sizeId || '').replace('x', '×')} ({it.sqftPerSheet} Sq.Ft/{invoiceItemUnit(it)})
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-zinc-900">{it.qty} {invoiceItemUnit(it)}{Number(it.qty) === 1 ? '' : 's'}</td>
                      <td className="py-2 px-3 text-right font-mono text-zinc-700">{it.totalSqFt}</td>
                      {showPrices && (
                        <>
                          <td className="py-2 px-3 text-right font-mono">{fmtINR(it.ratePerSqFt)}</td>
                          <td className="py-2 px-3 text-right font-mono">{it.discountPct || 0}%</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-zinc-950">{fmtINR(it.taxable)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-zinc-100 font-bold text-zinc-900 border-t border-zinc-300">
                    <td colSpan={2} className="py-2 px-3">
                      Total Quantity
                    </td>
                    <td className="py-2 px-3 text-right font-mono">{totalQty} {quantityUnit}{totalQty === 1 ? '' : 's'}</td>
                    <td className="py-2 px-3 text-right font-mono">{(bill.items || []).reduce((a, b) => a + Number(b.totalSqFt || 0), 0).toFixed(2)} Sq.Ft</td>
                    {showPrices && <td colSpan={3} />}
                  </tr>
                </tfoot>
              </table>
            </div>

            {showPrices ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div className="p-3 rounded-xl border border-zinc-300 bg-zinc-50/70 space-y-1 text-[10px]">
                  <div className="font-bold uppercase text-zinc-500 flex items-center gap-1">
                    <Receipt className="w-3 h-3" /> Bank &amp; Terms
                  </div>
                  {(isGst || isQuote) && (
                    <div>
                      Bank: <strong>{issuer.bankName}</strong> • A/C: <strong className="font-mono">{issuer.accountNo}</strong> • IFSC:{' '}
                      <strong className="font-mono">{issuer.ifsc}</strong>
                    </div>
                  )}
                  {!isQuote && !isCreditNote && (
                    <div className="pt-0.5 flex flex-wrap gap-3 text-[11px]">
                      <span>
                        Receipts paid (before refunds): <strong className="text-emerald-700 font-mono">{fmtINR(bill.paidAmount)}</strong>
                      </span>
                      <span>
                        Current balance due: <strong className="text-rose-700 font-mono">{fmtINR(due)}</strong>
                      </span>
                    </div>
                  )}
                  {!isQuote && <CreditDetails credit={credit} />}
                  {issuer.invoiceTerms && <div className="pt-1 text-[9.5px] text-zinc-500 border-t border-zinc-200">{issuer.invoiceTerms}</div>}
                </div>

                <div className="p-3.5 rounded-xl border border-zinc-300 bg-zinc-50 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-zinc-600">Taxable Goods Value</span>
                    <span className="font-mono font-bold">{fmtINR(bill.subTaxable)}</span>
                  </div>
                  {(Number(bill.loadingCharges || 0) > 0 || Number(bill.freightCharges || 0) > 0) && (
                    <div className="flex justify-between">
                      <span className="text-zinc-600">Loading / Freight</span>
                      <span className="font-mono font-bold">{fmtINR(Number(bill.loadingCharges || 0) + Number(bill.freightCharges || 0))}</span>
                    </div>
                  )}
                  {(isGst || isQuote || (isCreditNote && bill.totalTaxAmt > 0)) && bill.taxMode === 'INTER' && (
                    <div className="flex justify-between text-indigo-800">
                      <span>IGST ({bill.gstRate}%)</span>
                      <span className="font-mono font-bold">{fmtINR(bill.igst)}</span>
                    </div>
                  )}
                  {(isGst || isQuote || (isCreditNote && bill.totalTaxAmt > 0)) && bill.taxMode !== 'INTER' && (
                    <>
                      <div className="flex justify-between text-indigo-800">
                        <span>CGST ({Number(bill.gstRate || 18) / 2}%)</span>
                        <span className="font-mono font-bold">{fmtINR(bill.cgst)}</span>
                      </div>
                      <div className="flex justify-between text-indigo-800">
                        <span>SGST ({Number(bill.gstRate || 18) / 2}%)</span>
                        <span className="font-mono font-bold">{fmtINR(bill.sgst)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-center border-t-2 border-zinc-900 pt-2 text-sm font-black text-zinc-950">
                    <span>{isCreditNote ? 'Credit Note Value' : isQuote ? 'Estimated Total' : 'Grand Total'}</span>
                    <span className="font-mono text-base">{fmtINR(bill.grandTotal)}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl border border-dashed border-amber-500 bg-amber-50 text-amber-900 font-semibold text-center">
                Gatekeeper / Loader Copy — Quantity verification only. Rates hidden.
              </div>
            )}

            <div className="grid grid-cols-2 gap-8 pt-6 text-[11px] text-zinc-600">
              <div className="border-t border-zinc-400 pt-1.5">Receiver / Driver Signature</div>
              <div className="border-t border-zinc-400 pt-1.5 text-right font-bold text-zinc-900">For {issuer.factoryName}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CreditDetails({ credit }) {
  if (!credit.entries.length) return null;
  const amount = (value) => value == null ? 'Not recorded' : fmtINR(value);
  return (
    <div className="pt-1 mt-1 border-t border-zinc-200 space-y-1 text-[10px]">
      <div className="flex justify-between gap-2 font-bold">
        <span>Credit notes total:</span><span>{fmtINR(credit.creditTotal)}</span>
      </div>
      {credit.entries.map((entry, index) => (
        <div key={`${entry.number}-${index}`} className="space-y-0.5">
          <div className="flex justify-between gap-2 font-semibold">
            <span>{entry.number} {entry.date && `· ${entry.date}`}</span><span>{fmtINR(entry.value)}</span>
          </div>
          <div className="flex justify-between gap-2"><span>Applied to balance</span><span>{amount(entry.applied)}</span></div>
          <div className="flex justify-between gap-2"><span>Refund total</span><span>{amount(entry.refundDue)}</span></div>
          <div className="flex justify-between gap-2"><span>Refund paid</span><span>{amount(entry.refundPaid)}</span></div>
          <div className="flex justify-between gap-2"><span>Refund pending</span><span>{amount(entry.pending)}</span></div>
        </div>
      ))}
      {!credit.allDetailed && <p className="text-amber-800">Some older credit notes lack adjustment details; check the original records.</p>}
    </div>
  );
}
