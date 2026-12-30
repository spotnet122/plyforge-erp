import { jobPortion, allocatePress } from '../utils/registers.js';
import React, { useMemo, useState } from 'react';
import { BarChart3, Download, TrendingUp } from 'lucide-react';
import { analyzeFactory } from '../utils/factoryInsights';
import { analyzeEfficiencyAndTraps } from '../utils/ceoIntelligence';
import { currentMonthISO, exportRowsToCSV, fmtINR, todayISO } from '../utils/plywoodMath';

export default function InsightsPage({ data, theme = {}, activeRole = 'OWNER', showToast, controlledPeriod, onPeriodChange }) {
  const isOwner = activeRole === 'OWNER';
  const t = {
    cardBg: theme.cardBg || 'bg-white border border-stone-200 shadow-sm',
    inputBg: theme.inputBg || 'border border-stone-300 bg-white text-stone-900',
    subtleBg: theme.subtleBg || 'bg-stone-50',
    tableHead: theme.tableHead || 'bg-stone-100 text-stone-700',
    tableRowHover: theme.tableRowHover || 'hover:bg-stone-50',
    divideCls: theme.divideCls || 'divide-stone-200',
    textMain: theme.textMain || 'text-stone-900',
    textSoft: theme.textSoft || 'text-stone-700',
    textMuted: theme.textMuted || 'text-stone-500',
  };

  const [area, setArea] = useState('All');
  const [localPeriod, setLocalPeriod] = useState(isOwner ? 'ALL' : 'DAILY');
  const periodMode = controlledPeriod || localPeriod;
  const setPeriodMode = onPeriodChange || setLocalPeriod; // 'DAILY' | 'WEEKLY' | 'MONTH' | 'ALL' | 'CUSTOM'
  const [fromDate, setFromDate] = useState(`${currentMonthISO()}-01`);
  const [toDate, setToDate] = useState(todayISO());

  const activePeriod = useMemo(() => {
    const today = todayISO();
    if (periodMode === 'DAILY') return { fromDate: today, toDate: today };
    if (periodMode === 'WEEKLY') {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 6);
      return { fromDate: d.toISOString().slice(0, 10), toDate: today };
    }
    if (periodMode === 'MONTH') return { fromDate: `${currentMonthISO()}-01`, toDate: today };
    if (periodMode === 'CUSTOM') return { fromDate, toDate };
    return {};
  }, [periodMode, fromDate, toDate]);

  const report = useMemo(() => analyzeFactory(data, todayISO(), activePeriod), [data, activePeriod]);
  const traps = useMemo(() => analyzeEfficiencyAndTraps(data, todayISO()), [data]);
  const visibleFindings = useMemo(
    () => (isOwner ? report.findings : report.findings.filter((item) => !/profit|margin|cash|financ|credit|pric|receiv|payabl|expense|sales/i.test(`${item.area} ${item.title}`))),
    [isOwner, report.findings]
  );
  const areas = ['All', ...new Set(visibleFindings.map((item) => item.area))];
  const findings = area === 'All' ? visibleFindings : visibleFindings.filter((item) => item.area === area);
  const metrics = report.metrics;

  const productionCost = new Map();
  for (const batch of data.productionBatches || []) {
    if (activePeriod.fromDate && batch.date < activePeriod.fromDate) continue;
    if (activePeriod.toDate && batch.date > activePeriod.toDate) continue;
    allocatePress(productionCost, batch);
  }
  const contractorCost = new Map();
  for (const job of data.contractJobs || []) {
    if (activePeriod.fromDate && (job.approvedOn || job.receivedOn || job.date) < activePeriod.fromDate) continue;
    if (activePeriod.toDate && (job.approvedOn || job.receivedOn || job.date) > activePeriod.toDate) continue;

    if (!['APPROVED', 'SETTLED'].includes(job.status)) continue;
    const totalGood = job.outputs.reduce((sum, item) => sum + Number(item.goodQty || 0), 0);
    if (!totalGood) continue;
    for (const output of job.outputs) {
      const row = contractorCost.get(output.productId) || { cost: 0, qty: 0 };
      row.cost += jobPortion(job, output, data.finishedProducts);
      row.qty += Number(output.goodQty || 0);
      contractorCost.set(output.productId, row);
    }
  }
  const comparison = [...productionCost]
    .filter(([id]) => contractorCost.has(id))
    .map(([id, own]) => ({
      name: data.finishedProducts.find((item) => item.id === id)?.name || 'Unlisted product',
      own: own.qty ? own.cost / own.qty : 0,
      contractor: contractorCost.get(id).cost / contractorCost.get(id).qty,
      ownQty: own.qty,
      contractorQty: contractorCost.get(id).qty,
    }));

  return (
    <div className="space-y-4 animate-enter">
      <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="p-2 rounded-xl bg-violet-100 text-violet-700 shrink-0">
            <BarChart3 className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-black truncate ${t.textMain}`}>{isOwner ? 'Profit & Deep Analytics' : 'Daily & Weekly Work Analytics'}</h2>
            <p className={`text-[11px] truncate ${t.textMuted}`}>
              {isOwner
                ? 'Simple view of profit, margins, customer earnings & action alerts.'
                : 'Daily and 7-day output, rejection, waste, drying, and operational alerts (no profit/margin data).'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className={`flex items-center gap-1 p-1 rounded-xl border border-violet-500/20 ${t.subtleBg}`}>
            {(isOwner
              ? [
                  { id: 'DAILY', label: 'Today' },
                  { id: 'WEEKLY', label: '7 Days' },
                  { id: 'MONTH', label: 'This Month' },
                  { id: 'ALL', label: 'All Time' },
                  { id: 'CUSTOM', label: 'Custom' },
                ]
              : [
                  { id: 'DAILY', label: 'Daily (Today)' },
                  { id: 'WEEKLY', label: 'Weekly (7 Days)' },
                ]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodMode(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  periodMode === p.id ? 'bg-violet-600 text-white shadow' : t.textSoft
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {periodMode === 'CUSTOM' && (
            <div className="flex items-center gap-1.5">
              <input
                aria-label="From Date"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className={`px-2 py-1 rounded-lg font-mono text-[11px] ${t.inputBg}`}
              />
              <span className={t.textMuted}>to</span>
              <input
                aria-label="To Date"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className={`px-2 py-1 rounded-lg font-mono text-[11px] ${t.inputBg}`}
              />
            </div>
          )}
        </div>
      </header>

      <div className={`grid gap-3 grid-cols-2 ${isOwner ? 'lg:grid-cols-4 2xl:grid-cols-6' : 'lg:grid-cols-4'}`}>
        {(isOwner
          ? [
              ['Net sales before tax', fmtINR(metrics.documentSales.netBeforeTax)],
              ['Est. Invoice Margin', fmtINR(metrics.estimatedGrossMargin)],
              ['Net Cashflow', fmtINR(metrics.netCashflow)],
              ['Yield / Rejection', `${metrics.yieldPct}% / ${metrics.rejectionPct}%`],
              ['Customer dues', fmtINR(metrics.receivables)],
              ['Pay suppliers / contractors', `${fmtINR(metrics.supplierDues)} / ${fmtINR(metrics.contractorDues)}`],
              ['Due back from suppliers', fmtINR(metrics.supplierRefundsDue)],
              ['Cash In / Out', `${fmtINR(metrics.cashIn)} / ${fmtINR(metrics.cashOut)}`],
              ['Raw Stock Value', fmtINR(metrics.rawStockValue)],
              ['Finished Stock Value', fmtINR(metrics.finishedStockValue)],
              ['Recorded Expenses', fmtINR(metrics.expenses)],
              ['Advisor Alerts', String(report.findings.length)],
            ]
          : [
              ['Yield / Rejection', `${metrics.yieldPct}% / ${metrics.rejectionPct}%`],
              ['Operational Alerts', String(visibleFindings.length)],
              ['Dead Stock SKUs', String(traps.deadStock.length)],
              ['Ranked Contractors', String(traps.contractorRanking.length)],
            ]
        ).map(([label, value]) => (
          <div key={label} className={`rounded-2xl p-3.5 min-w-0 ${t.cardBg}`}>
            <p className={`text-[10px] font-bold uppercase tracking-wider leading-tight ${t.textMuted}`}>{label}</p>
            <p className={`mt-1 text-sm sm:text-base font-black font-mono break-words ${t.textMain}`}>{value}</p>
            {label === 'Raw Stock Value' && (
              <p className={`mt-1 text-[11px] ${t.textMuted}`}>
                Drying inventory loss (period): {fmtINR(metrics.dryingLossValue)}
                {metrics.dryingLossUnknown > 0 && ` · ${metrics.dryingLossUnknown} older lot(s) with value unrecorded`}
                <span className="block">Not an additional cash expense.</span>
              </p>
            )}
            {label === 'Net sales before tax' && (
              <p className={`mt-1 text-[11px] ${t.textMuted}`}>
                Gross {fmtINR(metrics.documentSales.grossBeforeTax)} · Credits {fmtINR(metrics.documentSales.creditsBeforeTax)}
                <span className="block">Goods {fmtINR(metrics.documentSales.goods)} · Loading &amp; freight {fmtINR(metrics.documentSales.charges)}</span>
              </p>
            )}
          </div>
        ))}
      </div>

      {isOwner && (
        <p className={`text-[11px] px-1 ${t.textMuted}`}>Net sales uses each invoice and credit note’s own date. Product/customer margin tables instead track invoices issued in the selected period with their linked returns; they may differ. Dues and stock balances are current values.</p>
      )}

      <section className={`rounded-2xl p-4 space-y-3 ${t.cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={`text-xs sm:text-sm font-black flex items-center gap-1.5 ${t.textMain}`}>
            <TrendingUp className="w-4 h-4 text-violet-600" /> Advisor Findings &amp; Recommended Actions ({findings.length})
          </h3>
          <div className="flex gap-2">
            <select
              className={`rounded-xl px-2.5 py-1.5 text-xs font-bold ${t.inputBg}`}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              aria-label="Filter area"
            >
              {areas.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <button
              type="button"
              className="rounded-xl bg-violet-600 hover:bg-violet-700 px-3 py-1.5 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
              onClick={() => {
                exportRowsToCSV(
                  'factory-insights.csv',
                  ['Priority', 'Area', 'Finding', 'Evidence', 'Suggested Action', 'Record'],
                  findings.map((item) => [item.severity, item.area, item.title, item.evidence, item.action, item.ref])
                );
                showToast('Insights exported.');
              }}
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
          </div>
        </div>
        {findings.length === 0 ? (
          <p className={`text-xs ${t.textMuted}`}>No actionable alerts triggered for the selected filter.</p>
        ) : (
          <div className="grid gap-2.5 lg:grid-cols-2">
            {findings.map((item, index) => (
              <article key={`${item.ref}-${item.area}-${index}`} className={`rounded-xl border border-stone-200/70 p-3 text-xs ${t.subtleBg}`}>
                <div className="flex items-start justify-between gap-2">
                  <strong className={t.textMain}>{item.title}</strong>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-black shrink-0 ${item.severity === 'High' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}
                  >
                    {item.severity}
                  </span>
                </div>
                <p className={`mt-1 ${t.textSoft}`}>{item.evidence}</p>
                <p className="mt-1.5 font-semibold text-emerald-700">Next: {item.action}</p>
                <p className={`mt-1 text-[10px] font-mono ${t.textMuted}`}>
                  {item.area} · Ref: {item.ref}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-2 min-w-0">
        {isOwner && (
        <section className={`rounded-2xl p-4 min-w-0 ${t.cardBg}`}>
          <h3 className={`mb-2 text-xs font-black uppercase tracking-wider ${t.textMain}`}>Billed Product Sales &amp; Indicative Margins</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead className={t.tableHead}>
                <tr>
                  <th className="px-2 py-2">Product</th>
                  <th className="px-2 py-2 text-right">Sheets</th>
                  <th className="px-2 py-2 text-right">Goods before tax</th>
                  <th className="px-2 py-2 text-right">Est. Cost</th>
                  <th className="px-2 py-2 text-right">Margin</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${t.divideCls}`}>
                {report.products.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`py-4 text-center ${t.textMuted}`}>
                      No billed product sales in this period.
                    </td>
                  </tr>
                ) : (
                  report.products.map((item) => (
                    <tr key={item.productId} className={t.tableRowHover}>
                      <td className={`px-2 py-2 font-semibold ${t.textMain}`}>
                        {item.name} ({item.size})
                      </td>
                      <td className="px-2 py-2 text-right font-mono">{item.qty}</td>
                      <td className="px-2 py-2 text-right font-mono">{fmtINR(item.revenue)}</td>
                      <td className="px-2 py-2 text-right font-mono">{item.marginPct === null ? 'Cost missing' : fmtINR(item.estimatedCost)}</td>
                      <td
                        className={`px-2 py-2 text-right font-mono font-bold ${item.marginPct !== null && item.marginPct < 10 ? 'text-rose-600' : 'text-emerald-600'}`}
                      >
                        {item.marginPct === null ? 'N/A' : `${item.marginPct}%`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
        )}

        {isOwner && (
        <section className={`rounded-2xl p-4 min-w-0 ${t.cardBg}`}>
          <h3 className={`mb-2 text-xs font-black uppercase tracking-wider ${t.textMain}`}>Billed Customer Profit &amp; Margin</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-xs">
              <thead className={t.tableHead}>
                <tr>
                  <th className="px-2 py-2">Customer / Party</th>
                  <th className="px-2 py-2 text-right">Sheets</th>
                  <th className="px-2 py-2 text-right">Goods before tax</th>
                  <th className="px-2 py-2 text-right">Est. Profit</th>
                  <th className="px-2 py-2 text-right">Due</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${t.divideCls}`}>
                {(report.customers || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`py-4 text-center ${t.textMuted}`}>
                      No customer billing in this period.
                    </td>
                  </tr>
                ) : (
                  report.customers.map((c) => (
                    <tr key={c.partyId} className={t.tableRowHover}>
                      <td className={`px-2 py-2 font-semibold ${t.textMain}`}>
                        {c.name}
                        {c.city ? ` (${c.city})` : ''}
                      </td>
                      <td className="px-2 py-2 text-right font-mono">{c.qty}</td>
                      <td className="px-2 py-2 text-right font-mono">{fmtINR(c.revenue)}</td>
                      <td
                        className={`px-2 py-2 text-right font-mono font-bold ${c.estimatedProfit !== null && c.estimatedProfit < 0 ? 'text-rose-600' : 'text-emerald-600'}`}
                      >
                        {c.estimatedProfit === null ? 'Cost N/A' : `${fmtINR(c.estimatedProfit)} (${c.marginPct}%)`}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-rose-600">{fmtINR(c.balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
        )}

        <section className={`rounded-2xl p-4 min-w-0 ${t.cardBg}`}>
          <h3 className={`mb-1 text-xs font-black uppercase tracking-wider ${t.textMain}`}>{isOwner ? 'Dead Stock & Cash Trap' : 'Slow-Moving / Dead Stock'}</h3>
          <p className={`mb-2 text-[11px] ${t.textMuted}`}>
            {isOwner ? `Unsold SKUs tying up working capital (${fmtINR(traps.deadStockTotalValue)} total).` : 'Unsold SKUs sitting idle in godown.'}
          </p>
          {traps.deadStock.length === 0 ? (
            <p className={`text-xs ${t.textMuted}`}>No dead stock flagged.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={t.tableHead}>
                  <tr>
                    <th className="px-2 py-1.5">SKU</th>
                    <th className="px-2 py-1.5 text-right">Idle</th>
                    {isOwner && <th className="px-2 py-1.5 text-right">Locked ₹</th>}
                    {isOwner && <th className="px-2 py-1.5 text-right">Clearance</th>}
                  </tr>
                </thead>
                <tbody className={`divide-y ${t.divideCls}`}>
                  {traps.deadStock.map((d) => (
                    <tr key={d.productId} className={t.tableRowHover}>
                      <td className={`px-2 py-1.5 font-semibold ${t.textMain}`}>
                        {d.name} ({d.sheetStock} sh)
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono">{d.daysIdle}d</td>
                      {isOwner && <td className="px-2 py-1.5 text-right font-mono text-amber-700">{fmtINR(d.lockedValue)}</td>}
                      {isOwner && (
                        <td className="px-2 py-1.5 text-right font-mono">
                          -{d.suggestedDiscountPct}% ({fmtINR(d.cashReleaseEstimate)})
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={`rounded-2xl p-4 min-w-0 ${t.cardBg}`}>
          <h3 className={`mb-1 text-xs font-black uppercase tracking-wider ${t.textMain}`}>Contractor Waste &amp; Diesel Efficiency</h3>
          <p className={`mb-2 text-[11px] ${t.textMuted}`}>
            Diesel: {traps.fuel.litresPerHour ?? '—'} L/hr
            {isOwner && (
              <>
                {' · '}
                {traps.fuel.costPer100Sheets !== null ? fmtINR(traps.fuel.costPer100Sheets) + ' / 100 sh' : 'Log fuel & output'}
              </>
            )}
            {traps.fuel.dieselSpike && <span className="ml-1 font-bold text-rose-600">(+{traps.fuel.dieselSpike.spikePct}% spike!)</span>}
          </p>
          {traps.contractorRanking.length === 0 ? (
            <p className={`text-xs ${t.textMuted}`}>No approved contractor jobs to rank yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className={t.tableHead}>
                  <tr>
                    <th className="px-2 py-1.5">Contractor</th>
                    <th className="px-2 py-1.5 text-right">Jobs</th>
                    <th className="px-2 py-1.5 text-right">Waste %</th>
                    <th className="px-2 py-1.5 text-right">Reject %</th>
                    {isOwner && <th className="px-2 py-1.5 text-right">Waste ₹</th>}
                  </tr>
                </thead>
                <tbody className={`divide-y ${t.divideCls}`}>
                  {traps.contractorRanking.map((c) => (
                    <tr key={c.contractorId} className={t.tableRowHover}>
                      <td className={`px-2 py-1.5 font-semibold ${t.textMain}`}>{c.name}</td>
                      <td className="px-2 py-1.5 text-right font-mono">{c.jobs}</td>
                      <td className={`px-2 py-1.5 text-right font-mono ${c.wastePct > 5 ? 'text-rose-600 font-bold' : ''}`}>{c.wastePct}%</td>
                      <td className={`px-2 py-1.5 text-right font-mono ${c.rejectPct > 5 ? 'text-rose-600 font-bold' : ''}`}>{c.rejectPct}%</td>
                      {isOwner && <td className="px-2 py-1.5 text-right font-mono">{fmtINR(c.wasteValue)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {isOwner && (
        <section className={`rounded-2xl p-4 min-w-0 xl:col-span-2 ${t.cardBg}`}>
          <h3 className={`mb-1 text-xs font-black uppercase tracking-wider ${t.textMain}`}>Contractor vs In-House Unit Cost Comparison</h3>
          <p className={`mb-2 text-[11px] ${t.textMuted}`}>Cost per accepted sheet across approved contractor jobs and in-house press runs.</p>
          {comparison.length === 0 ? (
            <p className={`text-xs ${t.textMuted}`}>No product has both approved contractor and in-house production records in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-xs">
                <thead className={t.tableHead}>
                  <tr>
                    <th className="px-2 py-2">Product</th>
                    <th className="px-2 py-2 text-right">In-House / Sh</th>
                    <th className="px-2 py-2 text-right">Contractor / Sh</th>
                    <th className="px-2 py-2 text-right">Difference</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${t.divideCls}`}>
                  {comparison.map((item) => (
                    <tr key={item.name} className={t.tableRowHover}>
                      <td className={`px-2 py-2 font-bold ${t.textMain}`}>{item.name}</td>
                      <td className="px-2 py-2 text-right font-mono">
                        {fmtINR(item.own)} ({item.ownQty} Sh)
                      </td>
                      <td className="px-2 py-2 text-right font-mono">
                        {fmtINR(item.contractor)} ({item.contractorQty} Sh)
                      </td>
                      <td className={`px-2 py-2 text-right font-mono font-bold ${item.contractor > item.own ? 'text-amber-600' : 'text-emerald-600'}`}>
                        {fmtINR(item.contractor - item.own)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}
