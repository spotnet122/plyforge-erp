import React from 'react';
import { fmtINR } from '../utils/plywoodMath';

export default function PriceComparison({ entries, value, effectiveValue, unit, kind }) {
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
        <div role="status" className={`rounded-lg border p-2 shadow-md ${difference > 0 ? 'border-amber-400 bg-amber-50 text-amber-950' : difference < 0 ? 'border-emerald-400 bg-emerald-50 text-emerald-950' : 'border-stone-300 bg-stone-50 text-stone-900'}`}>
          Last {kind.toLowerCase()} rate {fmtINR(previous.rate)} / {unit} · {previous.date}
          <strong className="ml-2">{difference === 0 ? 'Rate unchanged' : `${difference > 0 ? '+' : ''}${fmtINR(difference)} (${percent > 0 ? '+' : ''}${percent}%)`}</strong>
        </div>
      )}
      {previous && effectiveValue !== undefined && value !== '' && <p className="rounded-lg bg-sky-50 p-2 text-sky-950">
        Effective rate: {fmtINR(effectiveValue)} / {unit} versus previous {fmtINR(previousEffective)}
        {' · '}{effectiveDifference > 0 ? 'Higher by ' : effectiveDifference < 0 ? 'Lower by ' : 'Unchanged '}{effectiveDifference === 0 ? '' : fmtINR(Math.abs(effectiveDifference))}
        {kind === 'Purchase' ? ' (freight included)' : ' (discount included)'}
      </p>}
      <details className="rounded-lg border border-stone-200 bg-white text-stone-900">
        <summary className="cursor-pointer px-2 py-1.5 font-semibold">Full {kind.toLowerCase()} price history ({history.length})</summary>
        <div className="max-h-52 overflow-auto">
          <table className="w-full text-left">
            <thead><tr><th className="p-2">Date</th><th className="p-2">Party</th><th className="p-2">Quantity</th><th className="p-2">Rate / {unit}</th><th className="p-2">Effective</th><th className="p-2">Document</th></tr></thead>
            <tbody>{history.map((entry, index) => <tr key={`${entry.id}-${index}`} className="border-t">
              <td className="p-2">{entry.date}</td><td className="p-2">{entry.party}</td>
              <td className="p-2">{entry.qty}</td><td className="p-2">{fmtINR(entry.rate)}</td><td className="p-2">{fmtINR(entry.effectiveRate ?? entry.rate)}</td><td className="p-2">{entry.reference || entry.id}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
