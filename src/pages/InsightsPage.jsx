import React, { useMemo, useState } from 'react';
import { analyzeFactory } from '../utils/factoryInsights';
import { exportRowsToCSV, fmtINR } from '../utils/plywoodMath';

const card = 'rounded-xl border border-stone-200 bg-white p-4 shadow-sm';

export default function InsightsPage({ data, showToast }) {
  const [area, setArea] = useState('All');
  const report = useMemo(() => analyzeFactory(data), [data]);
  const areas = ['All', ...new Set(report.findings.map((item) => item.area))];
  const findings = area === 'All' ? report.findings : report.findings.filter((item) => item.area === area);
  const metrics = report.metrics;

  const productionCost = new Map();
  for (const batch of data.productionBatches || []) {
    const good = Number(batch.aGradeSheets || 0);
    if (good > 0) {
      const row = productionCost.get(batch.productId) || { cost: 0, qty: 0 };
      row.cost += Number(batch.totalBatchCost || 0); row.qty += good;
      productionCost.set(batch.productId, row);
    }
  }
  const contractorCost = new Map();
  for (const job of data.contractJobs || []) {
    if (!['APPROVED', 'SETTLED'].includes(job.status)) continue;
    const totalGood = job.outputs.reduce((sum, item) => sum + Number(item.goodQty || 0), 0);
    if (!totalGood) continue;
    for (const output of job.outputs) {
      const row = contractorCost.get(output.productId) || { cost: 0, qty: 0 };
      row.cost += (Number(job.rawCost || 0) + Number(job.charge || 0)) * Number(output.goodQty || 0) / totalGood;
      row.qty += Number(output.goodQty || 0);
      contractorCost.set(output.productId, row);
    }
  }
  const comparison = [...productionCost].filter(([id]) => contractorCost.has(id)).map(([id, own]) => ({
    name: data.finishedProducts.find((item) => item.id === id)?.name || id,
    own: own.qty ? own.cost / own.qty : 0,
    contractor: contractorCost.get(id).cost / contractorCost.get(id).qty,
    ownQty: own.qty, contractorQty: contractorCost.get(id).qty,
  }));

  return <div className="space-y-5 text-stone-900">
    <header><h2 className="text-xl font-black">Factory Analytics & Rule-based Advisor</h2>
      <p className="text-sm text-stone-600">Suggestions are calculated from the records shown below. They never change stock or money automatically.</p></header>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ['Sales excluding tax', metrics.salesExTax], ['Estimated gross margin', metrics.estimatedGrossMargin],
        ['Customer receivables', metrics.receivables], ['Supplier + contractor dues', metrics.supplierDues + metrics.contractorDues],
        ['Raw stock value', metrics.rawStockValue], ['Finished stock value', metrics.finishedStockValue],
        ['Recorded expenses', metrics.expenses], ['Alerts requiring review', report.findings.length, false],
      ].map(([label, value, money = true]) => <div key={label} className={card}><p className="text-xs font-semibold text-stone-500">{label}</p><p className="mt-2 text-xl font-black">{money ? fmtINR(value) : value}</p></div>)}
    </div>
    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
      Margin is an estimate: billed line revenue after discount minus current SKU production cost. It excludes tax, freight allocation, payroll, overhead, opening balances and changes in historical cost. Cost-covered sales: {fmtINR(metrics.costCoverage)}. Confirm actual profit with accounts before acting.
    </p>
    <section className={card + ' space-y-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Recommended actions ({findings.length})</h3>
        <div className="flex gap-2">
          <select className="rounded-lg border px-2 py-1 text-sm" value={area} onChange={(event) => setArea(event.target.value)} aria-label="Filter area">
            {areas.map((item) => <option key={item}>{item}</option>)}
          </select>
          <button type="button" className="rounded-lg bg-stone-900 px-3 py-1 text-sm font-semibold text-white" onClick={() => {
            exportRowsToCSV('plyforge-rule-based-insights.csv', ['Priority', 'Area', 'Finding', 'Evidence', 'Suggested action', 'Record'], findings.map((item) => [item.severity, item.area, item.title, item.evidence, item.action, item.ref]));
            showToast('Insights exported.');
          }}>Export CSV</button>
        </div>
      </div>
      {findings.length === 0 && <p className="text-sm text-stone-600">No rule triggered for this area.</p>}
      <div className="grid gap-2 lg:grid-cols-2">{findings.map((item, index) => <article key={`${item.ref}-${item.area}-${index}`} className="rounded-lg border p-3 text-sm">
        <div className="flex items-start justify-between gap-2"><strong>{item.title}</strong><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${item.severity === 'High' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{item.severity}</span></div>
        <p className="mt-1 text-stone-700">{item.evidence}</p><p className="mt-2 text-emerald-900"><b>Next:</b> {item.action}</p>
        <p className="mt-1 text-xs text-stone-500">{item.area} · Record {item.ref}</p>
      </article>)}</div>
    </section>
    <div className="grid gap-4 xl:grid-cols-2 min-w-0">
      <section className={`${card} min-w-0`}><h3 className="mb-2 font-bold">Product sales and indicative margins</h3>
        <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-xs"><thead><tr className="border-b"><th className="py-2">Product</th><th>Sheets</th><th>Ex-tax sales</th><th>Current-cost estimate</th><th>Margin</th></tr></thead><tbody>
          {report.products.map((item) => <tr key={item.productId} className="border-b"><td className="py-2">{item.name} ({item.size})</td><td>{item.qty}</td><td>{fmtINR(item.revenue)}</td><td>{item.marginPct === null ? 'Cost missing' : fmtINR(item.estimatedCost)}</td><td>{item.marginPct === null ? 'Unknown' : `${item.marginPct}%`}</td></tr>)}
        </tbody></table></div>
      </section>
      <section className={`${card} min-w-0`}><h3 className="mb-2 font-bold">Contractor vs in-house unit cost</h3>
        <p className="mb-2 text-xs text-stone-600">Indicative cost per accepted sheet from recorded jobs and batches. Compare only after matching grade, size, raw material and overhead rules.</p>
        {comparison.length === 0 ? <p className="text-sm text-stone-600">No SKU has both approved contractor and in-house production records yet.</p> :
          <div className="overflow-x-auto"><table className="w-full min-w-[400px] text-left text-xs"><thead><tr className="border-b"><th className="py-2">Product</th><th>In-house</th><th>Contractor</th><th>Difference</th></tr></thead><tbody>
            {comparison.map((item) => <tr key={item.name} className="border-b"><td className="py-2">{item.name}</td><td>{fmtINR(item.own)} ({item.ownQty} Sh)</td><td>{fmtINR(item.contractor)} ({item.contractorQty} Sh)</td><td>{fmtINR(item.contractor - item.own)}</td></tr>)}
          </tbody></table></div>}
      </section>
    </div>
  </div>;
}
