import React, { useState } from 'react';
import { ClipboardList, Fuel } from 'lucide-react';
import { fmtINR, todayISO } from '../utils/plywoodMath.js';

const labelShift = { DAY: 'Day', NIGHT: 'Night', OTHER: 'Other' };
const start = () => ({ date: todayISO(), shift: 'DAY', skuId: '', workerCount: '', shiftHours: '8', pressHours: '', notes: '' });
const startFuel = () => ({ date: todayISO(), shift: 'DAY', generator: '', meterStart: '', meterEnd: '', litres: '', cost: '', notes: '' });

export default function FactoryOperationsPanel({ data, theme, showToast, onSave }) {
  const [shift, setShift] = useState(start);
  const [fuel, setFuel] = useState(startFuel);
  const [errors, setErrors] = useState({});
  const field = 'w-full rounded-xl border border-stone-400/30 px-3 py-2 text-sm ' + theme.inputBg;
  const submit = (event, type, row) => {
    event.preventDefault(); setErrors(prev => ({ ...prev, [type]: '' }));
    try { onSave(type, row); showToast?.(type === 'shift' ? 'Shift plan saved.' : 'Generator reading saved. No expense posted.'); }
    catch (error) { setErrors(prev => ({ ...prev, [type]: error.message || 'Could not save record.' })); }
  };
  const common = (row, set) => <>
    <label className="text-xs font-semibold">Date<input className={field} required type="date" value={row.date} onChange={e => set({ ...row, date:e.target.value })}/></label>
    <label className="text-xs font-semibold">Shift<select className={field} value={row.shift} onChange={e => set({ ...row, shift:e.target.value })}>{Object.entries(labelShift).map(([key,l]) => <option key={key} value={key}>{l}</option>)}</select></label>
  </>;
  const number = (row, set, key, title, step='0.01') => <label className="text-xs font-semibold">{title}<input className={field} type="number" min="0" step={step} required value={row[key]} onChange={e => set({ ...row, [key]:e.target.value })}/></label>;
  const plans = [...(data.ceoShiftPlans || [])].sort((a,b) => b.date.localeCompare(a.date)).slice(0,8);
  const logs = [...(data.ceoFuelLogs || [])].sort((a,b) => b.date.localeCompare(a.date)).slice(0,8);
  return (
    <section aria-label="Daily factory inputs" className="mt-6 grid min-w-0 gap-4 lg:grid-cols-2">
      <form className={theme.cardBg+' min-w-0 rounded-2xl p-4 sm:p-5 space-y-3'} onSubmit={e=>submit(e,'shift',shift)}>
        <h3 className="flex items-center gap-2 text-sm font-black"><ClipboardList size={17}/> Daily crew &amp; press plan</h3>
        <p className={'text-xs '+theme.textMuted}>Save day and night shifts separately. Re-saving the same date and shift replaces its plan.</p>
        <div className="grid grid-cols-2 gap-2">{common(shift,setShift)}
          <label className="text-xs font-semibold col-span-2">Primary SKU<select required className={field} value={shift.skuId} onChange={e=>setShift({...shift,skuId:e.target.value})}><option value="">Select product</option>{(data.finishedProducts || []).map(p=><option key={p.id} value={p.id}>{p.name} · {p.sizeId} · {p.thickness}</option>)}</select></label>
          {number(shift,setShift,'workerCount','Assigned workers','1')}{number(shift,setShift,'shiftHours','Shift hours')}{number(shift,setShift,'pressHours','Available press hours')}
        </div>
        {errors.shift&&<p role="alert" className="text-xs text-rose-700">{errors.shift}</p>}
        <button className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white">Save shift plan</button>
        {plans.length>0&&<ul className="space-y-1 text-xs">{plans.map(p=><li className="break-words" key={p.id}>{p.date} · {labelShift[p.shift]} · {(data.finishedProducts||[]).find(s=>s.id===p.skuId)?.name || p.skuId} · {p.workerCount*p.shiftHours} worker-hours · {p.pressHours} press hours</li>)}</ul>}
      </form>
      <form className={theme.cardBg+' min-w-0 rounded-2xl p-4 sm:p-5 space-y-3'} onSubmit={e=>submit(e,'fuel',fuel)}>
        <h3 className="flex items-center gap-2 text-sm font-black"><Fuel size={17}/> Generator &amp; diesel log</h3>
        <p className={'text-xs '+theme.textMuted}>Meter and fuel use by shift. Reference cost here does not duplicate an Accounts expense.</p>
        <div className="grid grid-cols-2 gap-2">{common(fuel,setFuel)}
          <label className="text-xs font-semibold col-span-2">Generator<input className={field} value={fuel.generator} required onChange={e=>setFuel({...fuel,generator:e.target.value})} placeholder="DG-1"/></label>
          {number(fuel,setFuel,'meterStart','Opening meter (h)')}{number(fuel,setFuel,'meterEnd','Closing meter (h)')}{number(fuel,setFuel,'litres','Diesel used (L)')}{number(fuel,setFuel,'cost','Reference cost (₹)')}
        </div>
        {errors.fuel&&<p role="alert" className="text-xs text-rose-700">{errors.fuel}</p>}
        <button className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white">Save generator log</button>
        {logs.length>0&&<ul className="space-y-1 text-xs">{logs.map(p=><li className="break-words" key={p.id}>{p.date} · {p.generator} · {labelShift[p.shift]} · {p.hours} h · {p.litres} L · {fmtINR(p.cost)}</li>)}</ul>}
      </form>
    </section>
  );
}
