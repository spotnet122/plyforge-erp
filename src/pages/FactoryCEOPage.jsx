import { ArrowRight } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { capacityPlan, CAPACITY_FIELDS, CAPACITY_MATERIAL_FIELDS, dailyActual, factoryExceptions } from '../utils/factoryCEO.js';
import { analyzeFactory } from '../utils/factoryInsights.js';
import { getCEORules, ceoRulesPatch, DECISION_RULE_KEYS, CEO_RULE_FIELDS } from '../utils/ceoRules.js';
import CEOIntelligencePanel from '../components/CEOIntelligencePanel.jsx';
import { DataCard, DataTable, KpiRow, PageHeader, StatusBadge, TabBar } from '../components/ErpUI.jsx';
import { todayISO, fmtINR } from '../utils/plywoodMath.js';

const fields = [
  ['workers', 'Workers'],
  ['hours', 'Hours per worker'],
  ['unitsPerWorkerHour', 'Units per worker-hour'],
  ['presses', 'Presses'],
  ['pressHours', 'Run hours per press'],
  ['cycleMinutes', 'Minutes / cycle'],
  ['unitsPerCycle', 'Units / cycle'],
  ['plannedLossPct', 'Expected reject %'],
];
export default function FactoryCEOPage({ data, theme: t, showToast, onNavigate, onSaveAction, onSaveSettings, controlledTab, hideHeader = false, footerRight = null }) {
  const [internalTab, setInternalTab] = useState('radar'); // 'radar' | 'decisions' | 'cash' | 'planner'
  const ceoTab = controlledTab || internalTab;
  const setCeoTab = setInternalTab;
  const [day, setDay] = useState(todayISO),
    [sku, setSku] = useState(''),
    [inputs, setInputs] = useState({}),
    [materials, setMaterials] = useState([{ id: '', available: '', perUnit: '' }]),
    [days, setDays] = useState(() => getCEORules(data.settings)),
    [draft, setDraft] = useState(null);
  const rulesKey = JSON.stringify(getCEORules(data.settings));
  useEffect(() => {
    setDays(JSON.parse(rulesKey));
  }, [rulesKey]);
  const [rulesError, setRulesError] = useState('');
  const savedRules = getCEORules(data.settings);
  const dirtyRules = DECISION_RULE_KEYS.some(k => String(days[k]) !== String(savedRules[k]));
  const saveDecisionRules = (e) => {
    e.preventDefault();
    setRulesError('');
    try {
      onSaveSettings(ceoRulesPatch(days, DECISION_RULE_KEYS));
      showToast?.('Decision rules updated.');
    } catch (error) {
      setRulesError(error.message);
    }
  };
  const plan = capacityPlan({ ...inputs, material: materials.map((x) => (x.id ? x : {})) });
  const actual = dailyActual(data, day, sku);
  let reviewRules = savedRules;
  try { reviewRules = getCEORules({...data.settings,...ceoRulesPatch(days,DECISION_RULE_KEYS)}); } catch { /* use the saved settings until draft is valid */ }
  const alerts = factoryExceptions(data, day, reviewRules);
  const insights = analyzeFactory(data, day, { fromDate: day, toDate: day });
  const growthAll = analyzeFactory(data, day).growth;
  const panel = (t?.cardBg || 'bg-white') + ' rounded-2xl border p-4 space-y-3';
  const field = 'rounded border px-2 py-1.5 w-full ' + (t?.inputBg || '');
  const tasks = data.ceoActions || [];
  const raw = data.rawMaterials || [],
    products = data.finishedProducts || [];
  const recipe = data.bomRecipes?.[sku];
  const savedShifts = (data.ceoShiftPlans || []).filter((p) => p.date === day && p.skuId === sku);
  const metrics = [
    ['QC accepted', actual.accepted],
    ['Rejected', actual.reject],
    ['Awaiting QC', actual.pending],
    ['Logged press runs', actual.loggedRuns],
    ['Recorded cycles', actual.cycles],
  ];
  return (
    <main className="space-y-4">
      {!hideHeader && (
      <PageHeader
        icon={Sparkles}
        iconCls="bg-violet-100 text-violet-700"
        title="Profit & Advice"
        subtitle="Owner-only growth radar: PO diffs, contractor output, expenses, own staff & party follow-ups."
        theme={t}
        actions={
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className={`px-3 py-1.5 rounded-xl text-xs font-mono ${t?.inputBg || ''}`} />
        }
        tabs={
          <TabBar
            theme={t}
            active={ceoTab}
            onChange={setCeoTab}
            accentCls="bg-violet-600 text-white shadow-sm"
            items={[
              { id: 'radar', label: 'Growth Radar' },
              { id: 'decisions', label: 'Decisions & Actions', count: alerts.length + tasks.filter((x) => x.status === 'OPEN').length },
              { id: 'cash', label: 'Cash vs Margin' },
              { id: 'planner', label: 'Capacity Planner' },
            ]}
          />
        }
      />
      )}

      {ceoTab === 'radar' && (
        <div className="space-y-4">
          <KpiRow
            theme={t}
            items={[
              {
                label: 'Est. Net Operating Profit',
                value: growthAll.profitBridge.estNetOperating !== null ? fmtINR(growthAll.profitBridge.estNetOperating) : '—',
                hint: growthAll.profitBridge.netMarginPct !== null ? `${growthAll.profitBridge.netMarginPct}% net · after exp & wages` : 'Add SKU costs to compute',
                tone: growthAll.profitBridge.estNetOperating > 0 ? 'emerald' : growthAll.profitBridge.estNetOperating < 0 ? 'rose' : 'sky',
              },
              { label: 'PO Diff Bills', value: growthAll.poVariances.length, hint: 'Rate / qty mismatches', tone: growthAll.poVariances.length ? 'amber' : 'emerald' },
              {
                label: 'Raw Stock Alerts',
                value: growthAll.rawBurn.filter((r) => r.status === 'CRITICAL' || r.status === 'LOW').length,
                hint: `${growthAll.rawBurn.length} raw items tracked`,
                tone: growthAll.rawBurn.some((r) => r.status === 'CRITICAL') ? 'rose' : 'emerald',
              },
              {
                label: 'Press Scale (Sh / Round)',
                value: growthAll.pressScale.avgSheetsPerRound ?? '—',
                hint: `${growthAll.pressScale.rounds} rounds · ${growthAll.pressScale.totalHours}h`,
                tone: 'indigo',
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <DataCard theme={t} title="Door vs Ply Profit Mix" subtitle="Exact sales & estimated margin split between Flush Doors and Plywood.">
              <DataTable
                theme={t}
                minWidth="min-w-[360px]"
                emptyText="Record Door or Ply sales to compare margins."
                headers={[{ label: 'Line' }, { label: 'Sheets', align: 'right' }, { label: 'Sales', align: 'right' }, { label: 'Est. Profit / %', align: 'right' }]}
                rows={[growthAll.productMix.door, growthAll.productMix.ply].map((m) => (
                  <tr key={m.label}>
                    <td className="px-3.5 py-2 font-bold">{m.label}</td>
                    <td className="px-3.5 py-2 text-right font-mono">{m.qty}</td>
                    <td className="px-3.5 py-2 text-right font-mono">{fmtINR(m.revenue)}</td>
                    <td className="px-3.5 py-2 text-right font-mono font-bold">
                      {m.estimatedMargin === null ? (
                        <StatusBadge tone="amber">Cost missing</StatusBadge>
                      ) : (
                        <>
                          {fmtINR(m.estimatedMargin)} ({m.marginPct}%)
                          {m.hasUncostedSkus && <span className="ml-1 text-[10px] font-normal text-amber-700" title="Computed only on SKUs with recorded cost">*</span>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              />
            </DataCard>

            <DataCard theme={t} title="Profit Bridge & Press Speed" subtitle="Where your money goes from ex-tax sales to net operating profit.">
              <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs h-full">
                <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                  <div className="text-[10px] font-bold uppercase opacity-70">Sales (Ex-Tax)</div>
                  <div className="text-sm font-black font-mono mt-0.5">{fmtINR(growthAll.profitBridge.salesExTax)}</div>
                </div>
                <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                  <div className="text-[10px] font-bold uppercase opacity-70">Unlinked Expenses</div>
                  <div className="text-sm font-black font-mono text-rose-700 mt-0.5">{fmtINR(growthAll.profitBridge.unlinkedExpenses)}</div>
                  {growthAll.profitBridge.linkedOverheadExcluded > 0 && (
                    <div className="text-[10px] opacity-65">{fmtINR(growthAll.profitBridge.linkedOverheadExcluded)} in job cost</div>
                  )}
                </div>
                <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                  <div className="text-[10px] font-bold uppercase opacity-70">Gross Staff Wages</div>
                  <div className="text-sm font-black font-mono text-amber-700 mt-0.5">{fmtINR(growthAll.profitBridge.ownWages)}</div>
                </div>
                <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                  <div className="text-[10px] font-bold uppercase opacity-70">Contractor Bills</div>
                  <div className="text-sm font-black font-mono mt-0.5">{fmtINR(growthAll.profitBridge.contractorCharges)}</div>
                </div>
                <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                  <div className="text-[10px] font-bold uppercase opacity-70">Avg Sh / Hour</div>
                  <div className="text-sm font-black font-mono text-indigo-700 mt-0.5">{growthAll.pressScale.avgSheetsPerHour ?? '—'}</div>
                </div>
                <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                  <div className="text-[10px] font-bold uppercase opacity-70">Avg Min / Round</div>
                  <div className="text-sm font-black font-mono text-cyan-700 mt-0.5">{growthAll.pressScale.avgMinutesPerRound ?? '—'}</div>
                </div>
              </div>
            </DataCard>
          </div>

          <DataCard theme={t} title="Raw Material Burn & Days-Left Radar" subtitle="Predicts when Resin (Ltr), Core/Face (Sq.Ft / CFT), or Glue (KG) will run out and flags high waste.">
            <DataTable
              theme={t}
              minWidth="min-w-[680px]"
              emptyText="Add raw materials in Purchase & Raw to track live burn & days left."
              headers={[
                { label: 'Raw Material' },
                { label: 'Stock Qty', align: 'right' },
                { label: 'Avg Rate', align: 'right' },
                { label: '30d Burn / Day', align: 'right' },
                { label: 'Waste %', align: 'right' },
                { label: 'Days Left', align: 'center' },
              ]}
              rows={growthAll.rawBurn.map((r) => (
                <tr key={r.id}>
                  <td className="px-3.5 py-2 font-bold">{r.name}</td>
                  <td className="px-3.5 py-2 text-right font-mono">{r.stockQty} <span className="opacity-70">{r.unit}</span></td>
                  <td className="px-3.5 py-2 text-right font-mono">{fmtINR(r.avgCost)}/{r.unit}</td>
                  <td className="px-3.5 py-2 text-right font-mono">{r.used30d > 0 ? `${r.avgDailyUsed} ${r.unit}/d` : '—'}</td>
                  <td className="px-3.5 py-2 text-right"><StatusBadge tone={r.wastePct >= 5 ? 'rose' : 'emerald'}>{r.wastePct}%</StatusBadge></td>
                  <td className="px-3.5 py-2 text-center">
                    <StatusBadge tone={r.status === 'CRITICAL' ? 'rose' : r.status === 'LOW' ? 'amber' : r.status === 'OK' ? 'emerald' : 'stone'}>
                      {r.daysLeft !== null ? `${r.daysLeft}d` : r.status === 'CRITICAL' ? 'Low' : 'No burn'}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            />
          </DataCard>

          <DataCard theme={t} title="PO vs Bill Differences" subtitle="Every mismatch between ordered PO and received bill.">
            <DataTable
              theme={t}
              minWidth="min-w-[680px]"
              emptyText="All received POs match ordered qty & rate."
              headers={[
                { label: 'Bill / PO' },
                { label: 'Supplier & Item' },
                { label: 'Driver / Vehicle' },
                { label: 'PO → Bill Rate', align: 'right' },
                { label: 'Impact', align: 'right' },
              ]}
              rows={growthAll.poVariances.map((v) => (
                <tr key={v.grnNumber}>
                  <td className="px-3.5 py-2 font-mono font-bold text-teal-700">{v.grnNumber} · {v.orderNumber}</td>
                  <td className="px-3.5 py-2"><strong>{v.rawName}</strong> <span className="opacity-70">({v.supplierName})</span></td>
                  <td className="px-3.5 py-2">{[v.broughtBy, v.vehicleNo].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-3.5 py-2 text-right font-mono">{fmtINR(v.orderedRate)} <ArrowRight aria-hidden="true" className="inline-block size-3 align-middle" /> {fmtINR(v.actualRate)}</td>
                  <td className="px-3.5 py-2 text-right">
                    <StatusBadge tone={v.rateDiff > 0 ? 'rose' : v.pendingAfter > 0 ? 'amber' : 'emerald'}>
                      {v.rateDiff !== 0 ? `${v.rateDiff > 0 ? '+' : ''}${fmtINR(v.valueDiff)}` : ''} {v.pendingAfter > 0 ? `${v.pendingAfter} short` : ''}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            />
          </DataCard>

          <DataCard theme={t} title="Contractor Supply vs Output" subtitle="Catch contractors holding extra material, high waste/rejects, or slow press output.">
            <DataTable
              theme={t}
              minWidth="min-w-[740px]"
              emptyText="No contractor jobs recorded yet."
              headers={[
                { label: 'Contractor' },
                { label: 'Issued Value', align: 'right' },
                { label: 'OK / Rejected', align: 'right' },
                { label: 'Reject %', align: 'right' },
                { label: 'Waste (₹ / %)', align: 'right' },
                { label: 'Press Rounds / Time', align: 'right' },
                { label: 'Pending', align: 'center' },
              ]}
              rows={growthAll.contractors.map((c) => (
                <tr key={c.contractorId}>
                  <td className="px-3.5 py-2 font-bold">{c.name}</td>
                  <td className="px-3.5 py-2 text-right font-mono">{fmtINR(c.issuedValue)}</td>
                  <td className="px-3.5 py-2 text-right font-mono">{c.goodQty} / {c.rejectedQty}</td>
                  <td className="px-3.5 py-2 text-right"><StatusBadge tone={c.rejectPct > 3 ? 'rose' : 'emerald'}>{c.rejectPct}%</StatusBadge></td>
                  <td className="px-3.5 py-2 text-right font-mono">{fmtINR(c.wasteValue)} <span className="opacity-70">({c.wastePct}%)</span></td>
                  <td className="px-3.5 py-2 text-right font-mono">
                    {c.pressRounds > 0 ? `${c.pressRounds}r · ${c.pressMinutes}m${c.avgSheetsPerRound ? ` (${c.avgSheetsPerRound}/r)` : ''}` : '—'}
                  </td>
                  <td className="px-3.5 py-2 text-center"><StatusBadge tone={c.issuedJobs > 0 ? 'amber' : 'emerald'}>{c.issuedJobs}</StatusBadge></td>
                </tr>
              ))}
            />
          </DataCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <DataCard theme={t} title="Expense Spikes (MoM)">
              <DataTable
                theme={t}
                minWidth="min-w-[360px]"
                emptyText="No sudden category expense jumps this month."
                headers={[{ label: 'Category' }, { label: 'Current', align: 'right' }, { label: 'Last Mo', align: 'right' }, { label: 'Jump', align: 'right' }]}
                rows={growthAll.expenseSpikes.map((e) => (
                  <tr key={e.category}>
                    <td className="px-3.5 py-2 font-bold">{e.category}</td>
                    <td className="px-3.5 py-2 text-right font-mono">{fmtINR(e.current)}</td>
                    <td className="px-3.5 py-2 text-right font-mono">{fmtINR(e.previous)}</td>
                    <td className="px-3.5 py-2 text-right"><StatusBadge tone={e.pct >= 50 ? 'rose' : 'amber'}>+{e.pct}%</StatusBadge></td>
                  </tr>
                ))}
              />
            </DataCard>

            <DataCard theme={t} title="Own Staff & Party Touch Summary" subtitle="Direct factory workers & customer relationship breakdown.">
              <div className="p-4 space-y-3 text-xs h-full flex flex-col justify-between">
                <div className="grid grid-cols-2 gap-3">
                  <div className={`rounded-xl p-3 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                    <div className="text-[10px] font-bold uppercase tracking-wide opacity-70">Own Workers</div>
                    <div className="text-xl font-black font-mono mt-0.5">{growthAll.staffing.activeStaffCount}</div>
                    <div className="text-[11px] opacity-75 mt-0.5">{growthAll.staffing.dryingHours} drying hrs · {fmtINR(growthAll.staffing.activeWages)}</div>
                  </div>
                  <div className={`rounded-xl p-3 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}>
                    <div className="text-[10px] font-bold uppercase tracking-wide opacity-70">Staff Status</div>
                    <div className="text-sm font-extrabold text-indigo-700 mt-1">{growthAll.staffing.verdict}</div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}><div className="text-base font-black font-mono">{growthAll.partySegments.regular.length}</div><div className="text-[10px] font-semibold opacity-75">Regular</div></div>
                  <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}><div className="text-base font-black font-mono">{growthAll.partySegments.newParties.length}</div><div className="text-[10px] font-semibold opacity-75">New</div></div>
                  <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}><div className="text-base font-black font-mono text-amber-700">{growthAll.partySegments.inactive.length}</div><div className="text-[10px] font-semibold opacity-75">Inactive</div></div>
                  <div className={`rounded-xl p-2.5 border ${t?.subtleBg || 'bg-stone-50 border-stone-200'}`}><div className="text-base font-black font-mono text-rose-700">{growthAll.partySegments.overdue.length}</div><div className="text-[10px] font-semibold opacity-75">Overdue</div></div>
                </div>
              </div>
            </DataCard>
          </div>

          <CEOIntelligencePanel data={data} theme={t} day={day} showToast={showToast} onNavigate={onNavigate} onSaveSettings={onSaveSettings} footerRight={footerRight} />
        </div>
      )}

      <div className={ceoTab === 'decisions' ? 'space-y-4' : 'hidden'}>
      <section aria-live="polite" className={panel}>
        <h3 className="font-bold text-sm">Action reminders · {day}</h3>
        {tasks.filter((x) => x.status === 'OPEN' && x.dueDate <= day).length === 0 ? (
          <p className="text-xs">No outstanding actions due by this date.</p>
        ) : (
          tasks
            .filter((x) => x.status === 'OPEN' && x.dueDate <= day)
            .map((x) => (
              <p className="text-xs" key={x.id}>
                {x.dueDate < day ? 'Overdue' : 'Due today'} · {x.owner} · {x.title} · {x.dueDate}
              </p>
            ))
        )}
      </section>
      {!((data.rawMaterials || []).length && (data.finishedProducts || []).length && (data.contractors || []).length) && (
        <section className={panel}>
          <h3 className="font-black">Start here · factory setup</h3>
          <p className="text-sm">
            Start with suppliers and POs in Purchase &amp; Raw, plywood/door items in Godown Stock, and contractors in Contractors. Receive the
            first real lot before recording drying or issuing to a contractor.{' '}
          </p>
        </section>
      )}
      </div>
      <div className={ceoTab === 'planner' ? 'space-y-4' : 'hidden'}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-bold">
          Business day
          <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className={field} />
        </label>
        <label className="text-xs font-bold">
          Output SKU
          <select
            value={sku}
            onChange={(e) => {
              setSku(e.target.value);
              setInputs({});
              setMaterials([{ id: '', available: '', perUnit: '' }]);
            }}
            className={field}
          >
            <option value="">All products (actuals only)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.thickness} · {p.sizeId}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {metrics.map(([k, v]) => (
          <div key={k} className={panel}>
            <div className="text-xs">{k}</div>
            <strong className="text-xl">{v}</strong>
          </div>
        ))}
      </div>
      <section className={panel}>
        <h3 className="font-black">Shift capacity and bottleneck</h3>
        <p className="text-xs">Use actual dry usable quantity and productive hours. Do not include outsourced travel: contractor work is on the same floor.</p>
        {!sku ? (
          <p>Select a SKU to calculate the plan.</p>
        ) : (
          <>
            {savedShifts.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {savedShifts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setInputs((prev) => ({ ...prev, workers: String(p.workerCount), hours: String(p.shiftHours), pressHours: String(p.pressHours) }))
                    }
                    className="rounded-lg border px-2 py-1 text-xs font-semibold"
                  >
                    Use {p.shift.toLowerCase()} shift inputs
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {fields.map(([k, label]) => (
                <label key={k} className="text-xs font-semibold">
                  {label}
                  <input
                    aria-label={label}
                    type="number"
                    min={CAPACITY_FIELDS[k].min}
                    max={CAPACITY_FIELDS[k].max}
                    step={CAPACITY_FIELDS[k].step}
                    aria-invalid={plan.invalid.includes(k)}
                    className={field}
                    value={inputs[k] ?? ''}
                    onChange={(e) => setInputs({ ...inputs, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            {recipe && (
              <p className="text-xs">
                Saved recipe per unit: core {recipe.corePerSheet}, face {recipe.facePerSheet}, glue {recipe.glueKgPerSheet} kg. Confirm matching materials and
                enter their actual dry stock below.
              </p>
            )}
            {materials.map((m, i) => (
              <div key={i} className="grid sm:grid-cols-4 gap-2">
                <label className="text-xs">
                  Material
                  <select
                    className={field}
                    value={m.id}
                    onChange={(e) => setMaterials(materials.map((a, j) => (j === i ? { ...a, id: e.target.value, available: '' } : a)))}
                  >
                    <option value="">Select material</option>
                    {raw
                      .filter((x) => x.id === m.id || !materials.some((y) => y.id === x.id))
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name} ({x.unit})
                        </option>
                      ))}
                  </select>
                </label>
                {['available', 'perUnit'].map((k) => (
                  <label key={k} className="text-xs">
                    {k === 'available' ? 'Usable quantity allocated' : 'Quantity per finished unit'}
                    <input
                      type="number"
                      min={CAPACITY_MATERIAL_FIELDS[k].min}
                      max={CAPACITY_MATERIAL_FIELDS[k].max}
                      step={CAPACITY_MATERIAL_FIELDS[k].step}
                      aria-invalid={plan.invalid.includes('material ' + (i+1) + ' ' + k)}
                      className={field}
                      value={m[k]}
                      onChange={(e) => setMaterials(materials.map((a, j) => (i === j ? { ...a, [k]: e.target.value } : a)))}
                    />
                  </label>
                ))}
                <button
                  type="button"
                  disabled={materials.length === 1}
                  className="text-xs text-rose-600 disabled:opacity-30"
                  onClick={() => setMaterials(materials.filter((_, j) => j !== i))}
                >
                  Remove material
                </button>
              </div>
            ))}
            <button
              type="button"
              className="text-xs font-bold text-teal-600"
              onClick={() => setMaterials([...materials, { id: '', available: '', perUnit: '' }])}
            >
              + Add material requirement
            </button>
            <div className="text-sm">
              {Object.entries(plan.limits).map(([k, v]) => (
                <span key={k} className="mr-4">
                  {k}: <b>{v ?? 'unknown'}</b>
                </span>
              ))}
            </div>
            {plan.invalid.length ? (
              <p role="alert" className="text-rose-700 text-sm">Invalid inputs: {plan.invalid.map(key => fields.find(([fieldKey]) => fieldKey === key)?.[1] || key).join(', ')}. Enter whole worker and press counts, hours from 0–24, and valid quantities. No target estimated.</p>
            ) : plan.gross === null ? (
              <p className="text-amber-700 text-sm">Missing inputs: {plan.missing.join(', ')}. No target estimated.</p>
            ) : (
              <p className="text-sm">
                <strong>{plan.gross} gross units</strong> · Bottleneck: {plan.bottlenecks.join(' + ')} · Expected accepted: {plan.accepted ?? 'enter reject %'}
                {plan.accepted !== null ? ' · Actual minus plan: ' + (actual.accepted - plan.accepted) : ''}
              </p>
            )}
          </>
        )}
      </section>
      </div>
      <div className={ceoTab === 'decisions' ? 'space-y-4' : 'hidden'}>
      <section className={panel}>
        <h3 className="font-black">Decisions that need attention</h3>
        <p className="text-xs">Confirm stock, lead times and party records before acting. Follow-ups are editable drafts only.</p>
        <form onSubmit={saveDecisionRules} className="space-y-2">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {[
            ['leadDays', 'Supplier lead days'],
            ['bufferDays', 'Safety buffer days'],
            ['quoteDays', 'Quote review days'],
            ['creditDays', 'Default credit review days'],
          ].map(([k, label]) => (
            <label key={k} className="text-xs">
              {label}
              <input type="number" min="0" max={CEO_RULE_FIELDS[k].max} step="1" required className={field} value={days[k] ?? ''} onChange={(e) => { setDays({ ...days, [k]: e.target.value }); setRulesError(''); }} />
            </label>
          ))}
        </div>
        {rulesError && <p role="alert" className="text-xs text-rose-700">{rulesError}</p>}
        {onSaveSettings && <div className="flex items-center gap-2 justify-end">
          {dirtyRules && <button type="button" onClick={() => {setDays(savedRules);setRulesError('');}} className="text-xs font-semibold">Revert</button>}
          <button type="submit" disabled={!dirtyRules} className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Save decision rules</button>
        </div>}
        </form>
        {!alerts.length && <p className="text-sm">No exceptions from the available records and inputs.</p>}
        {alerts.map((a) => (
          <article key={a.id} className="border rounded-lg p-3">
            <div className="text-xs font-bold text-teal-600">
              {a.group} · {a.owner} · Review by {a.deadline}
            </div>
            <strong>{a.title}</strong>
            <p className="text-xs">{a.reason}</p>
            <p className="text-sm">{a.action}</p>
            {onSaveAction && !tasks.some((x) => x.id === a.id) && (
              <button
                type="button"
                className="mr-3 text-xs font-bold text-teal-600"
                onClick={() => onSaveAction({ id: a.id, title: a.title, owner: a.owner, dueDate: a.deadline, status: 'OPEN', note: a.action, sourceRef: a.id })}
              >
                Add to action list
              </button>
            )}
            {a.draft && (
              <button type="button" className="text-xs font-bold text-teal-600" onClick={() => setDraft({ id: a.id, value: a.draft })}>
                Review follow-up draft
              </button>
            )}
            {draft?.id === a.id && (
              <div>
                <textarea aria-label="Follow-up draft" className={field} value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
                <button type="button" className="text-xs font-semibold" onClick={() => setDraft(null)}>
                  Close draft
                </button>
              </div>
            )}
          </article>
        ))}
      </section>
      {tasks.length > 0 && (
        <section className={panel}>
          <h3 className="font-black">Action list</h3>
          {tasks.map((x) => (
            <div className="border-b py-2" key={x.id}>
              <strong>{x.title}</strong>
              <p className="text-xs">
                {x.owner} · {x.dueDate} · {x.status}
              </p>
              {onSaveAction && x.status !== 'DONE' && (
                <button type="button" className="text-xs text-teal-600 font-bold" onClick={() => onSaveAction({ ...x, status: 'DONE' })}>
                  Mark done
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      </div>
      <div className={ceoTab === 'cash' ? 'space-y-4' : 'hidden'}>
        <KpiRow
          theme={t}
          items={[
            { label: 'Cash In', value: fmtINR(insights.metrics.cashIn), tone: 'emerald' },
            { label: 'Cash Out', value: fmtINR(insights.metrics.cashOut), tone: 'rose' },
            { label: 'Customer Dues', value: fmtINR(insights.metrics.receivables), tone: 'amber' },
            { label: 'Pay Suppliers', value: fmtINR(insights.metrics.supplierDues), hint: `Refund due: ${fmtINR(insights.metrics.supplierRefundsDue)}`, tone: 'sky' },
          ]}
        />
        <DataCard theme={t} title="Margin is Not Cash" subtitle="Margins use current recorded SKU cost, not audited historical lot cost. Missing cost is never treated as profit.">
          <DataTable
            theme={t}
            minWidth="min-w-[520px]"
            emptyText="No product sales recorded yet."
            headers={[
              { label: 'Product' },
              { label: 'Sales before tax', align: 'right' },
              { label: 'Estimated margin', align: 'right' },
            ]}
            rows={insights.products
              .filter((p) => !sku || p.productId === sku)
              .map((p) => (
                <tr key={p.productId}>
                  <td className="px-3.5 py-2 font-semibold">{p.name} · {p.size}</td>
                  <td className="px-3.5 py-2 text-right font-mono">{fmtINR(p.revenue)}</td>
                  <td className="px-3.5 py-2 text-right font-mono font-bold">
                    {p.estimatedMargin === null ? <StatusBadge tone="amber">Cost missing</StatusBadge> : fmtINR(p.estimatedMargin)}
                  </td>
                </tr>
              ))}
          />
        </DataCard>
      </div>
      {ceoTab !== 'radar' && footerRight && <div className="flex justify-end">{footerRight}</div>}
    </main>
  );
}
