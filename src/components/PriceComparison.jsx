import { ModalTrigger } from './ErpUI.jsx';
import React from 'react';
import { fmtINR } from '../utils/plywoodMath';

export default function PriceComparison({
  entries = [],
  value,
  effectiveValue,
  unit,
  kind,
  supplierIntel = null,
  dealerIntel = null,
}) {
  const history = [...entries].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const previous = history[0];
  const current = Number(value);
  const difference = previous && Number.isFinite(current) ? current - Number(previous.rate) : 0;
  const percent = previous?.rate ? Math.round((difference / previous.rate) * 100) : 0;
  const previousEffective = Number(previous?.effectiveRate ?? previous?.rate);
  const effectiveDifference = previous && Number.isFinite(Number(effectiveValue)) ? Number(effectiveValue) - previousEffective : 0;

  return (
    <div className="space-y-2 text-xs">
      {previous && value !== '' && (
        <div
          role="status"
          className={`rounded-lg border p-2 shadow-sm ${
            difference > 0
              ? 'border-amber-400 bg-amber-50 text-amber-950'
              : difference < 0
              ? 'border-emerald-400 bg-emerald-50 text-emerald-950'
              : 'border-stone-300 bg-stone-50 text-stone-900'
          }`}
        >
          Last {kind.toLowerCase()} rate {fmtINR(previous.rate)} / {unit} · {previous.date}
          <strong className="ml-2">
            {difference === 0 ? 'Rate unchanged' : `${difference > 0 ? '+' : ''}${fmtINR(difference)} (${percent > 0 ? '+' : ''}${percent}%)`}
          </strong>
        </div>
      )}

      {previous && effectiveValue !== undefined && value !== '' && (
        <p className="rounded-lg bg-sky-50 px-2 py-1.5 text-sky-950">
          Effective rate: {fmtINR(effectiveValue)} / {unit} vs previous {fmtINR(previousEffective)}
          {' · '}
          {effectiveDifference > 0 ? 'Higher by ' : effectiveDifference < 0 ? 'Lower by ' : 'Unchanged '}
          {effectiveDifference === 0 ? '' : fmtINR(Math.abs(effectiveDifference))}
          {kind === 'Purchase' ? ' (freight included)' : ' (discount included)'}
        </p>
      )}

      {supplierIntel && (
        <div className="grid gap-1.5 sm:grid-cols-2">
          <div className="rounded-lg border border-stone-200 bg-stone-50 p-2 text-stone-900">
            <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Same Supplier</div>
            {supplierIntel.sameSupplier.last ? (
              <div className="mt-0.5 space-y-0.5">
                <p className="font-bold">
                  Avg landed {fmtINR(supplierIntel.sameSupplier.avgLanded)} / {unit}
                  {supplierIntel.sameSupplier.avgRejectPct !== null && (
                    <span className="ml-1 font-normal text-rose-700">· {supplierIntel.sameSupplier.avgRejectPct}% reject</span>
                  )}
                </p>
                {supplierIntel.sameSupplier.extraCostOnQty !== null && supplierIntel.sameSupplier.extraCostOnQty !== 0 && (
                  <p className={`text-[11px] font-semibold ${supplierIntel.sameSupplier.extraCostOnQty > 0 ? 'text-amber-800' : 'text-emerald-700'}`}>
                    {supplierIntel.sameSupplier.extraCostOnQty > 0 ? '+' : ''}
                    {fmtINR(supplierIntel.sameSupplier.extraCostOnQty)} vs last receipt on this qty
                  </p>
                )}
              </div>
            ) : (
              <p className="mt-0.5 text-[11px] text-stone-500">First comparable receipt from this supplier.</p>
            )}
          </div>

          <div
            className={`rounded-lg border p-2 ${
              supplierIntel.bestOther?.savingOnQty > 0
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-stone-200 bg-white text-stone-900'
            }`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Other Suppliers</div>
            {supplierIntel.bestOther ? (
              <div className="mt-0.5 space-y-0.5">
                <p className="font-bold">
                  Best: {supplierIntel.bestOther.supplierName} · {fmtINR(supplierIntel.bestOther.lastLanded)} / {unit}
                  {supplierIntel.bestOther.rejectPct !== null && (
                    <span className="ml-1 font-normal">({supplierIntel.bestOther.rejectPct}% reject)</span>
                  )}
                </p>
                {supplierIntel.bestOther.savingOnQty > 0 ? (
                  <p className="text-[11px] font-bold text-emerald-800">
                    Potential saving: {fmtINR(supplierIntel.bestOther.savingOnQty)} on this qty
                  </p>
                ) : (
                  <p className="text-[11px] text-stone-600">Current landed rate is equal or cheaper.</p>
                )}
                {supplierIntel.lowestRejectOther &&
                  supplierIntel.lowestRejectOther.supplierId !== supplierIntel.bestOther.supplierId && (
                    <p className="text-[10px] text-stone-600">
                      Lowest reject: {supplierIntel.lowestRejectOther.supplierName} ({supplierIntel.lowestRejectOther.rejectPct}%)
                    </p>
                  )}
              </div>
            ) : (
              <p className="mt-0.5 text-[11px] text-stone-500">No comparable other-supplier receipts yet.</p>
            )}
          </div>
        </div>
      )}

      {dealerIntel && (
        <div className="space-y-1.5">
          <div className="grid gap-1.5 sm:grid-cols-2">
            <div
              className={`rounded-lg border p-2 ${
                dealerIntel.marginGuard.status === 'LOSS'
                  ? 'border-rose-400 bg-rose-50 text-rose-950'
                  : dealerIntel.marginGuard.status === 'THIN'
                  ? 'border-amber-400 bg-amber-50 text-amber-950'
                  : dealerIntel.marginGuard.status === 'OK'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-stone-200 bg-stone-50 text-stone-700'
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wide">Margin Guard (Target {dealerIntel.marginGuard.targetMarginPct}%)</div>
              {dealerIntel.marginGuard.marginPct !== null ? (
                <div className="mt-0.5 space-y-0.5">
                  <p className="font-bold">
                    {dealerIntel.marginGuard.status === 'LOSS' ? 'Loss warning · ' : dealerIntel.marginGuard.status === 'THIN' ? 'Thin margin · ' : 'Healthy · '}
                    {dealerIntel.marginGuard.marginPct}% ({fmtINR(dealerIntel.marginGuard.profitPerSheet)}/sh)
                  </p>
                  {dealerIntel.marginGuard.status !== 'OK' && dealerIntel.marginGuard.suggestedRate && (
                    <p className="text-[11px] font-semibold">
                      Suggested ≥ {fmtINR(dealerIntel.marginGuard.suggestedRate)}/{unit}
                      {dealerIntel.marginGuard.shortfallRs > 0 ? ` (gap ${fmtINR(dealerIntel.marginGuard.shortfallRs)})` : ''}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-0.5 text-[11px]">Add production cost on SKU to activate margin check.</p>
              )}
            </div>

            <div className="rounded-lg border border-stone-200 bg-white p-2 text-stone-900">
              <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">Other Dealers Range</div>
              {dealerIntel.others.count > 0 ? (
                <div className="mt-0.5 space-y-0.5">
                  <p className="font-bold">
                    {fmtINR(dealerIntel.others.minEffective)} – {fmtINR(dealerIntel.others.maxEffective)} / {unit}
                  </p>
                  <p className="text-[11px] text-stone-600">
                    Avg {fmtINR(dealerIntel.others.avgEffective)} · Highest: {dealerIntel.others.bestDealer}
                  </p>
                </div>
              ) : (
                <p className="mt-0.5 text-[11px] text-stone-500">No sales to other dealers for this SKU yet.</p>
              )}
            </div>
          </div>

          {(dealerIntel.sameDealer.isOverdue || dealerIntel.sameDealer.isOverLimit) && (
            <div role="alert" className="rounded-lg border border-rose-400 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-900">
              Credit Warning:
              {dealerIntel.sameDealer.isOverdue && (
                <span>
                  {' '}
                  Overdue {fmtINR(dealerIntel.sameDealer.overdueAmount)} ({dealerIntel.sameDealer.maxOverdueDays}d past {dealerIntel.sameDealer.creditDays}d terms).
                </span>
              )}
              {dealerIntel.sameDealer.isOverLimit && (
                <span>
                  {' '}
                  Balance {fmtINR(dealerIntel.sameDealer.balance)} exceeds credit limit {fmtINR(dealerIntel.sameDealer.creditLimit)}.
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <ModalTrigger
        label={`Full ${kind.toLowerCase()} price history (${history.length})`}
        title={`${kind} Price History`}
        maxWidth="max-w-3xl"
        buttonCls="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-stone-900 text-xs font-semibold cursor-pointer"
      >
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                <th className="p-2">Date</th>
                <th className="p-2">Party</th>
                <th className="p-2">Quantity</th>
                <th className="p-2">Rate / {unit}</th>
                <th className="p-2">Effective</th>
                <th className="p-2">Document</th>
              </tr>
            </thead>
            <tbody>
              {history.map((entry, index) => (
                <tr key={`${entry.id}-${index}`} className="border-t">
                  <td className="p-2">{entry.date}</td>
                  <td className="p-2">{entry.party}</td>
                  <td className="p-2">{entry.qty}</td>
                  <td className="p-2">{fmtINR(entry.rate)}</td>
                  <td className="p-2">{fmtINR(entry.effectiveRate ?? entry.rate)}</td>
                  <td className="p-2">{entry.reference || entry.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ModalTrigger>
    </div>
  );
}
