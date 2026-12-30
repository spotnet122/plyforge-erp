import { ArrowRight } from 'lucide-react';
import { ModalTrigger } from './ErpUI.jsx';
import React, { useMemo, useState } from 'react';
import { Copy, MessageCircle, Settings2, TrendingUp, AlertTriangle, Users, Fuel, PackageX } from 'lucide-react';
import { ceoRulesPatch, CEO_RULE_FIELDS } from '../utils/ceoRules.js';
import { buildCEOPlaybook, formatDailyCEOBrief, getCEORules } from '../utils/ceoIntelligence';
import { fmtINR, todayISO } from '../utils/plywoodMath';

export default function CEOIntelligencePanel({ data, theme = {}, day = todayISO(), showToast, onNavigate, onSaveSettings, footerRight = null }) {
  const playbook = useMemo(() => buildCEOPlaybook(data, day), [data, day]);
  const briefText = useMemo(() => formatDailyCEOBrief(data, day), [data, day]);
  const savedRules = getCEORules(data.settings);
  const [showRules, setShowRules] = useState(false);
  const [rulesDraft, setRulesDraft] = useState(savedRules);
  const [rulesError, setRulesError] = useState('');

  const card = `${theme.cardBg || 'bg-white border border-stone-200 shadow-sm'} rounded-2xl p-4 space-y-3`;
  const input = `w-full rounded-lg px-2 py-1.5 text-xs font-mono ${theme.inputBg || 'border border-stone-300 bg-white text-stone-900'}`;
  const muted = theme.textMuted || 'text-stone-500';
  const main = theme.textMain || 'text-stone-900';
  const soft = theme.textSoft || 'text-stone-700';
  const subtle = theme.subtleBg || 'bg-stone-50 border-stone-200 text-stone-900';
  const rowBorder = theme.divideCls || 'border-stone-200';

  const mp = playbook.manpower;
  const { fuel, deadStock, deadStockTotalValue, contractorRanking } = playbook.traps;

  const [share, setShare] = useState(null);
  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(briefText);
      setShare({ text: briefText, label: 'Copied. Paste the brief to share it.' });
      showToast?.('Daily CEO Brief copied — ready to paste in WhatsApp.');
    } catch {
      showToast?.('Copy blocked by browser. Select the text below manually.');
    }
  };

  const handleSaveRules = (e) => {
    e.preventDefault();
    if (!onSaveSettings) return;
    setRulesError('');
    try {
      onSaveSettings(ceoRulesPatch(rulesDraft));
      setShowRules(false);
      showToast?.('CEO alert & margin rules updated.');
    } catch (error) {
      setRulesError(error.message);
    }
  };

  const badgeClass = (kind) => {
    if (kind === 'LEAK') return 'bg-rose-100 text-rose-800';
    if (kind === 'SAVE') return 'bg-emerald-100 text-emerald-800';
    if (kind === 'CASH') return 'bg-amber-100 text-amber-900';
    return 'bg-sky-100 text-sky-800';
  };

  return (
    <div className="space-y-4">
      {/* Top KPI summary + Rules toggle */}
      <section className={card}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="min-w-0">
            <h3 className={`text-sm font-black uppercase tracking-wide ${main}`}>CEO Profit Playbook &amp; Control Center</h3>
            <p className={`text-xs ${muted}`}>
              Ranked by ₹ impact from actual records · {share?.text === briefText ? share.label : `Brief for ${day}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyBrief}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer hover:bg-emerald-500 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" /> Copy Brief
            </button>
            <a
              onClick={() => setShare({ text: briefText, label: 'WhatsApp draft opened. Confirm sending in WhatsApp.' })}
              href={`https://wa.me/?text=${encodeURIComponent(briefText)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-green-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-green-600 whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Draft
            </a>
            {onSaveSettings && (
              <button
                type="button"
                onClick={() => {
                  setRulesDraft(savedRules);
                  setRulesError('');
                  setShowRules((v) => !v);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap ${theme.subtleBg || 'bg-stone-50'} ${main}`}
              >
                <Settings2 className="w-3.5 h-3.5" /> Rules
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
          <div
            className={`rounded-xl p-3 border ${playbook.leaksTotalRs > 0 ? 'border-rose-200 bg-rose-50 text-rose-950' : subtle}`}
          >
            <div className="text-[10px] font-bold uppercase tracking-wide">Leaks / Savings Found</div>
            <div className="text-lg font-black font-mono">{fmtINR(playbook.leaksTotalRs)}</div>
          </div>
          <div className="rounded-xl p-3 border border-amber-200 bg-amber-50 text-amber-950">
            <div className="text-[10px] font-bold uppercase tracking-wide">Cash Locked / Overdue</div>
            <div className="text-lg font-black font-mono">{fmtINR(playbook.cashUnlockRs)}</div>
          </div>
          <div className="rounded-xl p-3 border border-cyan-200 bg-cyan-50 text-cyan-950">
            <div className="text-[10px] font-bold uppercase tracking-wide">Sheets / Worker-Day</div>
            <div className="text-lg font-black font-mono">{mp.avgSheetsPerWorkerDay ?? '—'}</div>
            <div className="text-[10px]">Wage/Sh: {mp.avgWagePerSheet !== null ? fmtINR(mp.avgWagePerSheet) : 'N/A'}</div>
          </div>
          <div className="rounded-xl p-3 border border-violet-200 bg-violet-50 text-violet-950">
            <div className="text-[10px] font-bold uppercase tracking-wide">Diesel / 100 Sheets</div>
            <div className="text-lg font-black font-mono">{fuel.costPer100Sheets !== null ? fmtINR(fuel.costPer100Sheets) : '—'}</div>
            <div className="text-[10px]">Avg: {fuel.litresPerHour ?? '—'} L/hr</div>
          </div>
        </div>

        {showRules && (
          <form onSubmit={handleSaveRules} className={`rounded-xl border border-teal-500/40 bg-teal-500/10 p-3 space-y-2 ${main}`}>
            <div className="text-xs font-black">Saved Factory Alert &amp; Margin Rules</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {[
                ['targetMarginPct', 'Target Margin %'],
                ['leadDays', 'Supplier Lead d'],
                ['bufferDays', 'Safety Buffer d'],
                ['quoteDays', 'Quote Review d'],
                ['creditDays', 'Credit Terms d'],
                ['deadStockDays', 'Dead Stock d'],
                ['dieselSpikePct', 'Diesel Spike %'],
              ].map(([k, label]) => (
                <label key={k} className="text-[10px] font-bold">
                  {label}
                  <input
                    type="number"
                    min="0"
                    max={CEO_RULE_FIELDS[k].max}
                    step={CEO_RULE_FIELDS[k].step}
                    required
                    className={input}
                    value={rulesDraft[k]}
                    onChange={(e) => setRulesDraft({ ...rulesDraft, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            {rulesError && <p role="alert" className="text-xs text-rose-700">{rulesError}</p>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setShowRules(false)} className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${muted}`}>
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-teal-700 px-3 py-1 text-xs font-bold text-white cursor-pointer hover:bg-teal-600">
                Save Rules
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Top Ranked Actions */}
      <section className={card}>
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600" />
          <h3 className={`text-xs font-black uppercase tracking-wider ${main}`}>
            Top Money-Leaks, Savings &amp; Cash Priorities ({playbook.rankedActions.length})
          </h3>
        </div>
        {playbook.rankedActions.length === 0 ? (
          <p className={`text-xs ${muted}`}>No critical leaks or overdue items detected from current records.</p>
        ) : (
          <div className="space-y-2">
            {playbook.rankedActions.slice(0, 8).map((item) => (
              <article key={item.id} className={`rounded-xl border ${rowBorder} p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase">
                    <span className={`rounded px-1.5 py-0.5 ${badgeClass(item.kind)}`}>{item.kind}</span>
                    <span className={muted}>{item.category}</span>
                    {item.impactRs > 0 && <span className={`font-mono ${main}`}>Impact: {fmtINR(item.impactRs)}</span>}
                  </div>
                  <div className={`text-xs font-bold mt-0.5 ${main}`}>{item.title}</div>
                  <div className={`text-[11px] ${muted}`}>{item.evidence}</div>
                  <div className={`text-[11px] font-semibold ${soft}`}>{item.action}</div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {item.draft && (
                    <a
                      onClick={() => setShare({ text: briefText, label: 'WhatsApp draft opened. Confirm sending in WhatsApp.' })}
                      href={`https://wa.me/?text=${encodeURIComponent(item.draft)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-green-600 px-2.5 py-1 text-[10px] font-bold text-white"
                    >
                      WhatsApp
                    </a>
                  )}
                  {onNavigate && item.nav && (
                    <button
                      type="button"
                      onClick={() => onNavigate(item.nav)}
                      className={`rounded-lg border ${rowBorder} px-2.5 py-1 text-[10px] font-bold cursor-pointer ${subtle}`}
                    >
                      Open
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Manpower + Demand & Top Money-Makers */}
      <div className="grid gap-4 lg:grid-cols-2 items-stretch">
        <section className={`${card} h-full flex flex-col`}>
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-600" />
            <h3 className={`text-xs font-black uppercase tracking-wider ${main}`}>Manpower vs Demand &amp; Own vs Contractor</h3>
          </div>
          {mp.productivityCoverage.incomplete && (
            <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
              Incomplete productivity data: {mp.matchedProdSheets30d} of {mp.totalProdSheets30d} accepted units match attendance dates over 30 days.
              {mp.productivityCoverage.approvedJobs > 0 && ` Linked work: ${mp.productivityCoverage.recordedJobHours}h across ${mp.productivityCoverage.jobsWithRecordedHours} of ${mp.productivityCoverage.approvedJobs} approved jobs.`}
              {' '}Match job work hours before assessing unmatched shifts. The production total includes all accepted output.
            </div>
          )}
          {mp.lowOutputFlag && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-2.5 text-xs text-rose-950">
              <strong>Low Output Flag ({mp.lowOutputFlag.date}):</strong> {mp.lowOutputFlag.workerDays} worker-days produced{' '}
              <strong>{mp.lowOutputFlag.actualSheets}</strong> sheets
              {mp.lowOutputFlag.expectedSheets !== null ? ` vs ~${mp.lowOutputFlag.expectedSheets} normal (−${mp.lowOutputFlag.pctDrop}%)` : ''}. Est. wage
              loss: <strong>{fmtINR(mp.lowOutputFlag.estimatedWageLoss)}</strong>.
            </div>
          )}
          <div
            className={`rounded-xl p-2.5 text-xs border ${mp.demandGap.status === 'SHORT_STAFF' ? 'border-amber-400 bg-amber-50 text-amber-950' : subtle}`}
          >
            <strong>7 days through {mp.demandGap.deadline}</strong>
            <p>
              Orders {mp.demandGap.openOrderQty} · covered by stock {mp.demandGap.covered} · replenishment {mp.demandGap.restockQty} · later orders{' '}
              {mp.demandGap.laterQty}. Pending QC excluded.
            </p>
            Net demand {mp.demandGap.totalDemand} · capacity
            {mp.demandGap.weeklyCapacity ?? 'needs attendance + output'}
            {mp.demandGap.status === 'SHORT_STAFF' && (
              <span className="block font-bold mt-0.5">
                Shortfall: {mp.demandGap.gap7d} sheets <ArrowRight aria-hidden="true" className="inline-block size-3.5 align-middle" /> add ~{mp.demandGap.extraWorkerDaysNeeded} worker-days / OT / contractor shift.
              </span>
            )}
            {mp.demandGap.status === 'IDLE' && (
              <span className="block font-semibold mt-0.5 text-sky-800">Capacity has headroom — avoid unnecessary OT this week.</span>
            )}
          </div>
          {mp.costCompare.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className={`text-[10px] uppercase ${muted}`}>
                    <th className="py-1">SKU</th>
                    <th className="py-1 text-right">Own / Sh</th>
                    <th className="py-1 text-right">Contractor / Sh</th>
                    <th className="py-1 text-right">Better</th>
                  </tr>
                </thead>
                <tbody>
                  {mp.costCompare.map((c) => (
                    <tr key={c.productId} className="border-t">
                      <td className="py-1.5 font-semibold">{c.name}</td>
                      <td className="py-1.5 text-right font-mono">{fmtINR(c.ownPerSheet)}</td>
                      <td className="py-1.5 text-right font-mono">{fmtINR(c.ctrPerSheet)}</td>
                      <td
                        className={`py-1.5 text-right font-bold ${c.winner === 'IN_HOUSE' ? 'text-emerald-500' : c.winner === 'CONTRACTOR' ? 'text-amber-500' : ''}`}
                      >
                        {c.winner === 'IN_HOUSE' ? 'In-House' : c.winner === 'CONTRACTOR' ? 'Contractor' : 'Tie'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className={`${card} h-full flex flex-col`}>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            <h3 className={`text-xs font-black uppercase tracking-wider ${main}`}>Top Margin SKUs to Push</h3>
          </div>
          {playbook.topMoneyMakers.length === 0 ? (
            <p className={`text-xs ${muted}`}>Record SKU production costs and sales to rank your highest-profit SKUs.</p>
          ) : (
            <table className="w-full text-xs text-left">
              <thead>
                <tr className={`text-[10px] uppercase ${muted}`}>
                  <th className="py-1">SKU</th>
                  <th className="py-1 text-right">Sheets</th>
                  <th className="py-1 text-right">Est. Profit</th>
                  <th className="py-1 text-right">Margin</th>
                </tr>
              </thead>
              <tbody>
                {playbook.topMoneyMakers.map((p) => (
                  <tr key={p.productId} className="border-t">
                    <td className="py-1.5 font-semibold">
                      {p.name} ({p.size})
                    </td>
                    <td className="py-1.5 text-right font-mono">{p.qty}</td>
                    <td className="py-1.5 text-right font-mono font-bold text-emerald-500">{fmtINR(p.estimatedMargin)}</td>
                    <td className="py-1.5 text-right font-mono">{p.marginPct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className={`mt-auto pt-3 border-t ${rowBorder} grid grid-cols-2 gap-3 text-xs`}>
            <div className="flex items-start gap-1.5">
              <PackageX className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Dead Stock ({deadStock.length})</div>
                <div className={muted}>
                  {fmtINR(deadStockTotalValue)} idle ≥ {savedRules.deadStockDays}d
                </div>
              </div>
            </div>
            <div className="flex items-start gap-1.5">
              <Fuel className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">Contractor Waste</div>
                <div className={muted}>{contractorRanking.length} ranked team(s)</div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Daily Brief Preview + Owner Tools balanced left/right row */}
      <div className={`flex flex-col sm:flex-row sm:items-center gap-2.5 ${footerRight ? 'sm:justify-between' : 'sm:justify-end'}`}>
        <ModalTrigger
          theme={theme}
          label="Preview Daily CEO Brief (WhatsApp Text)"
          title="Daily CEO Brief (WhatsApp Text)"
          maxWidth="max-w-xl"
          buttonCls={`rounded-xl px-4 py-2 text-xs font-extrabold ${theme.cardBg || 'bg-white border border-stone-200 shadow-sm'} ${main} inline-flex items-center justify-center gap-2 cursor-pointer hover:shadow-md transition whitespace-nowrap`}
        >
          <pre className={`whitespace-pre-wrap rounded-xl border p-3 text-xs font-sans ${subtle}`}>{briefText}</pre>
        </ModalTrigger>
        {footerRight}
      </div>
    </div>
  );
}
