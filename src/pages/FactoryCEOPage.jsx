import React, { useEffect, useState } from 'react';
import { capacityPlan, dailyActual, factoryExceptions } from '../utils/factoryCEO.js';
import { analyzeFactory } from '../utils/factoryInsights.js';
import { getCEORules } from '../utils/ceoIntelligence.js';
import CEOIntelligencePanel from '../components/CEOIntelligencePanel.jsx';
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
export default function FactoryCEOPage({ data, theme: t, showToast, onNavigate, onSaveAction, onSaveSettings }) {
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
  const plan = capacityPlan({ ...inputs, material: materials.map((x) => (x.id ? x : {})) });
  const actual = dailyActual(data, day, sku);
  const alerts = factoryExceptions(data, day, days);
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
      <header className="rounded-2xl bg-slate-900 text-white p-5">
        <p className="text-xs uppercase tracking-widest text-emerald-300">SSM Infratech • Operations</p>
        <h2 className="text-2xl font-black">Factory CEO</h2>
        <p className="text-sm text-slate-200">
          Daily production, manpower, costs, leaks and decisions. Recommendations do not place orders, post stock or send messages.
        </p>
      </header>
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
      <CEOIntelligencePanel data={data} theme={t} day={day} showToast={showToast} onNavigate={onNavigate} onSaveSettings={onSaveSettings} />
      {growthAll && (
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-black text-sm">Growth, Accountability &amp; Profit Radar</h3>
              <p className="text-[11px] opacity-75">PO differences, contractor supply-vs-output, expense spikes, own staff balance &amp; party follow-ups.</p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-black">Live DB</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            <div className={`rounded-xl p-3 space-y-1 ${t?.subtleBg || 'bg-stone-50'}`}>
              <div className="font-black text-teal-800">PO vs Bill Differences ({growthAll.poVariances.length})</div>
              {growthAll.poVariances.length === 0 ? (
                <p className="opacity-75">All received POs match ordered qty &amp; rate.</p>
              ) : (
                growthAll.poVariances.slice(0, 3).map((v) => (
                  <p key={v.grnNumber}>
                    <strong>{v.grnNumber}</strong> ({v.supplierName}): {v.rateDiff !== 0 ? `₹${v.rateDiff}/${v.unit} diff` : ''} {v.pendingAfter > 0 ? `· ${v.pendingAfter} short` : ''}
                    {v.broughtBy ? ` · ${v.broughtBy}` : ''}
                  </p>
                ))
              )}
            </div>
            <div className={`rounded-xl p-3 space-y-1 ${t?.subtleBg || 'bg-stone-50'}`}>
              <div className="font-black text-amber-800">Contractor Supply vs Output ({growthAll.contractors.length})</div>
              {growthAll.contractors.length === 0 ? (
                <p className="opacity-75">No contractor jobs recorded yet.</p>
              ) : (
                growthAll.contractors.slice(0, 3).map((c) => (
                  <p key={c.contractorId}>
                    <strong>{c.name}</strong>: {c.goodQty} ok / {c.rejectedQty} rej ({c.rejectPct}%) · ₹{c.issuedValue} issued
                    {c.issuedJobs > 0 ? ` · ${c.issuedJobs} pending` : ''}
                  </p>
                ))
              )}
            </div>
            <div className={`rounded-xl p-3 space-y-1 ${t?.subtleBg || 'bg-stone-50'}`}>
              <div className="font-black text-rose-800">Expense Spikes ({growthAll.expenseSpikes.length})</div>
              {growthAll.expenseSpikes.length === 0 ? (
                <p className="opacity-75">No sudden category expense jumps this month.</p>
              ) : (
                growthAll.expenseSpikes.slice(0, 3).map((e) => (
                  <p key={e.category}>
                    <strong>{e.category}</strong>: +{e.pct}% ({fmtINR(e.current)} vs {fmtINR(e.previous)})
                  </p>
                ))
              )}
            </div>
            <div className={`rounded-xl p-3 space-y-1 ${t?.subtleBg || 'bg-stone-50'}`}>
              <div className="font-black text-indigo-800">Own Staff Check (No Contractor Labour)</div>
              <p>
                <strong>{growthAll.staffing.activeStaffCount}</strong> own workers · {fmtINR(growthAll.staffing.activeWages)} wages · {growthAll.staffing.dryingHours} dry hrs
              </p>
              <p className="font-bold">{growthAll.staffing.verdict}</p>
            </div>
            <div className={`rounded-xl p-3 space-y-1 sm:col-span-2 ${t?.subtleBg || 'bg-stone-50'}`}>
              <div className="font-black text-violet-800">Party Touch &amp; Sales Follow-ups</div>
              <p>
                Regular (active 30d): <strong>{growthAll.partySegments.regular.length}</strong> · New: <strong>{growthAll.partySegments.newParties.length}</strong> · Inactive (30d+):{' '}
                <strong className="text-amber-700">{growthAll.partySegments.inactive.length}</strong> · Overdue dues:{' '}
                <strong className="text-rose-700">{growthAll.partySegments.overdue.length}</strong>
              </p>
              {growthAll.partySegments.inactive.slice(0, 2).map((p) => (
                <p key={p.id} className="text-[11px] opacity-80">
                  Follow up: {p.name} (last bill {p.idleDays} days ago)
                </p>
              ))}
            </div>
          </div>
        </section>
      )}
      {!((data.rawMaterials || []).length && (data.finishedProducts || []).length && (data.contractors || []).length) && (
        <section className={panel}>
          <h3 className="font-black">Start here · factory setup</h3>
          <p className="text-sm">
            Start with suppliers and POs in Purchase &amp; Raw, plywood/door items in Godown Stock, and contractors in Contractors. Receive the
            first real lot before recording drying or issuing to a contractor.{' '}
          </p>
        </section>
      )}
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
                    min="0"
                    step="any"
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
                      min="0"
                      step="any"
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
            {plan.gross === null ? (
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
      <section className={panel}>
        <h3 className="font-black">Decisions that need attention</h3>
        <p className="text-xs">Confirm stock, lead times and party records before acting. Follow-ups are editable drafts only.</p>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {[
            ['leadDays', 'Supplier lead days'],
            ['bufferDays', 'Safety buffer days'],
            ['quoteDays', 'Quote review days'],
            ['creditDays', 'Default credit review days'],
          ].map(([k, label]) => (
            <label key={k} className="text-xs">
              {label}
              <input type="number" min="0" step="1" className={field} value={days[k] ?? ''} onChange={(e) => setDays({ ...days, [k]: e.target.value })} />
            </label>
          ))}
        </div>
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
      <section className={panel}>
        <h3 className="font-black">Margin is not cash</h3>
        <p className="text-sm">
          Cash in {fmtINR(insights.metrics.cashIn)} · Cash out {fmtINR(insights.metrics.cashOut)} · Customer dues {fmtINR(insights.metrics.receivables)} ·
          Pay suppliers {fmtINR(insights.metrics.supplierDues)} · Due back from suppliers {fmtINR(insights.metrics.supplierRefundsDue)}
        </p>
        <p className="text-xs">Margins use current recorded SKU cost, not an audited historical lot cost. Missing cost is not treated as profit.</p>
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th align="left">Product</th>
                <th align="right">Sales before tax</th>
                <th align="right">Estimated margin</th>
              </tr>
            </thead>
            <tbody>
              {insights.products
                .filter((p) => !sku || p.productId === sku)
                .map((p) => (
                  <tr key={p.productId} className="border-t">
                    <td>
                      {p.name} · {p.size}
                    </td>
                    <td align="right">{fmtINR(p.revenue)}</td>
                    <td align="right">{p.estimatedMargin === null ? 'Cost missing' : fmtINR(p.estimatedMargin)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
