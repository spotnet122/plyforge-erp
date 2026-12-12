import React from 'react';
import { fmtINR } from '../utils/plywoodMath';

export default function PriceComparison({ entries, value, unit, kind }) {
  const history = [...entries].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const previous = history[0];
  const current = Number(value);
  const difference = previous && Number.isFinite(current) ? current - Number(previous.rate) : 0;
  const percent = previous?.rate ? Math.round((difference / previous.rate) * 100) : 0;

  return (
    <div className="space-y-2 text-xs">
      {previous && value !== '' && (
        <div role="status" className={`rounded-lg border p-2 shadow-md ${difference > 0 ? 'border-amber-400 bg-amber-50 text-amber-950' : difference < 0 ? 'border-emerald-400 bg-emerald-50 text-emerald-950' : 'border-stone-300 bg-stone-50 text-stone-900'}`}>
          Last {kind.toLowerCase()} rate {fmtINR(previous.rate)} / {unit} · {previous.date}
          <strong className="ml-2">{difference === 0 ? 'Rate unchanged' : `${difference > 0 ? '+' : ''}${fmtINR(difference)} (${percent > 0 ? '+' : ''}${percent}%)`}</strong>
        </div>
      )}
      <details className="rounded-lg border border-stone-200 bg-white text-stone-900">
        <summary className="cursor-pointer px-2 py-1.5 font-semibold">Full {kind.toLowerCase()} price history ({history.length})</summary>
        <div className="max-h-52 overflow-auto">
          <table className="w-full text-left">
            <thead><tr><th className="p-2">Date</th><th className="p-2">Party</th><th className="p-2">Quantity</th><th className="p-2">Rate / {unit}</th></tr></thead>
            <tbody>{history.map((entry, index) => <tr key={`${entry.id}-${index}`} className="border-t">
              <td className="p-2">{entry.date}</td><td className="p-2">{entry.party}</td>
              <td className="p-2">{entry.qty}</td><td className="p-2">{fmtINR(entry.rate)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
