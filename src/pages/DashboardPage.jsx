import React from 'react';
import { ArrowUpRight, ClipboardCheck, Factory, FilePlus2 } from 'lucide-react';
import { fmtINR, todayISO } from '../utils/plywoodMath';
import woodGrain from '../assets/plyforge-grain.svg';

const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const day = value => String(value || '').slice(0, 10);
const has = (role, allowed) => allowed.split(' ').includes(role);
const recent = rows => [...rows].sort((a,b) => String(b.when || '').localeCompare(String(a.when || ''))).slice(0,5);

export default function DashboardPage({ data, theme, activeRole = 'OWNER', onNavigate, onStartBill }) {
  const today = todayISO();
  const owner = activeRole === 'OWNER';
  const production = has(activeRole,'OWNER PURCHASE STORE PRODUCTION MUNIM');
  const jobs = has(activeRole,'OWNER PRODUCTION QUALITY ACCOUNTS HR ACCOUNTANT MUNIM');
  const inventory = has(activeRole,'OWNER PURCHASE STORE PRODUCTION SALES ACCOUNTS ACCOUNTANT MUNIM');
  const dispatch = has(activeRole,'OWNER STORE SALES ACCOUNTS ACCOUNTANT MUNIM');
  const billing = has(activeRole,'OWNER SALES ACCOUNTS ACCOUNTANT');
  const accounts = has(activeRole,'OWNER ACCOUNTS ACCOUNTANT');
  const haziri = has(activeRole,'OWNER HR ACCOUNTS PRODUCTION ACCOUNTANT MUNIM');
  const canSeeLots = has(activeRole,'OWNER PURCHASE STORE ACCOUNTS ACCOUNTANT');
  const lots = data.purchaseBills || [], work = data.contractJobs || [];
  const invoices = (data.bills || []).filter(b=>b.status !== 'VOID' && ['GST','NON_GST'].includes(b.billType));
  const shipments = new Map();
  for (const row of data.shipments || []) if (row.id) shipments.set(row.id,row);
  for (const bill of invoices) for (const row of bill.shipments || []) if (row.id) {
    shipments.set(row.id,{...row,partyName:bill.partyName});
  }
  const shipmentRows = [...shipments.values()].filter(row=>row.status !== 'CANCELLED');
  const dispatchRows = recent(shipmentRows.map(row=>({...row,when:row.date || row.dispatchedOn})));
  const linkedJobs = new Set(work.filter(job=>job.pressRuns?.length).map(job=>job.id));
  const pressIds = new Set(work.flatMap(job=>(job.pressRuns || []).map(run=>run.id)).filter(Boolean));
  const linkedRuns = work.flatMap(job=>(job.pressRuns || []).map(run=>({
    ...run, when:run.start || run.date, owner:job.contractorName || job.number,
    title:run.machine || 'Press', detail:[run.sizeId,run.thickness,run.cycles != null ? run.cycles+' cycles':null].filter(Boolean).join(' · '),
  })));
  const manualBatches = (data.productionBatches || []).filter(row=>!linkedJobs.has(row.contractJobId || row.jobId) && !pressIds.has(row.pressRunId));
  const batchRows = manualBatches.map(row=>({...row,when:row.date,title:row.machine || row.batchNo,owner:row.productName,detail:['Manual batch',row.shift].filter(Boolean).join(' · ')}));
  const pressRows = recent([...linkedRuns,...batchRows]);
  const ready = lots.filter(l=>num(l.drying?.remainingQty)>0);
  const issued = work.filter(j=>j.status==='ISSUED');
  const qc = work.filter(j=>j.status==='RECEIVED');
  const raw = data.rawMaterials || [], products = data.finishedProducts || [];
  const low = inventory ? raw.filter(r=>r.minQty != null && r.minQty !== '' && num(r.stockQty)<=num(r.minQty)) : [];
  const setup = owner && !raw.length && !products.length && !work.length;
  const acceptedToday = manualBatches.filter(b=>day(b.date)===today).reduce((sum,b)=>sum+num(b.aGradeSheets)+num(b.bGradeSheets),0)
    + work.filter(j=>['APPROVED','SETTLED'].includes(j.status) && day(j.approvedOn || j.receivedOn)===today).reduce((sum,j)=>sum+(j.outputs || []).reduce((n,o)=>n+num(o.goodQty),0),0);
  const money = value=>fmtINR(num(value));
  const card = theme.cardBg+' min-w-0 rounded-2xl border border-stone-400/20 p-4';
  const action = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-400/30 px-3 py-2 text-xs font-bold hover:border-teal-500 focus-visible:outline-2 focus-visible:outline-teal-600';
  const open = (id,label)=> <button type="button" onClick={()=>onNavigate(id)} className={action}>{label}<ArrowUpRight size={13}/></button>;
  const metrics = [
    canSeeLots && ['Dry material ready',ready.length,'Lots with stock left','border-emerald-500/40'],
    jobs && ['With contractor',issued.length,'Jobs still in progress','border-amber-500/40'],
    jobs && ['Checks pending',qc.length,'Received, not yet cleared','border-orange-500/40'],
    (production || jobs) && ['Good pieces today',acceptedToday,'Checked in and ready for stock','border-teal-500/40'],
    dispatch && ['On the way',shipmentRows.filter(r=>r.status==='DISPATCHED').length,'Sent, delivery not confirmed','border-blue-500/40'],
    dispatch && ['Delivered today',shipmentRows.filter(r=>r.status==='DELIVERED' && day(r.deliveredOn)===today).length,'Delivery confirmed','border-violet-500/40'],
  ].filter(Boolean);
  const alerts = [
    jobs && qc.length>0 && {label:qc.length+' jobs need checking',to:'contractor',button:'Open jobs'},
    jobs && issued.some(j=>j.date && day(j.date)<today) && {label:'Earlier contractor jobs still open',to:'contractor',button:'Review jobs'},
    inventory && low.length>0 && {label:low.length+' raw materials at or below minimum',to:production?'production':'stock',button:'Review stock'},
    dispatch && shipmentRows.some(r=>r.status==='DISPATCHED' && day(r.date) && day(r.date)<today) && {label:'Earlier dispatches still need delivery confirmation',to:'dispatch',button:'Open dispatch'},
  ].filter(Boolean);

  return <div className={'relative isolate space-y-4 rounded-3xl p-1 sm:p-3 '+theme.textMain}>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 rounded-3xl border border-amber-600/10 bg-amber-700/5 bg-repeat opacity-80" style={{backgroundImage:'url('+woodGrain+')',backgroundSize:'460px 280px'}} />
    <section className={card+' relative overflow-hidden border-t-2 border-t-amber-500/70'} aria-label="Factory today">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><p className={'text-xs font-semibold '+theme.textMuted}>{today}</p><h2 className="text-xl font-black">Factory today</h2></div>{owner&&open('ceo','Daily plan')}</div>
      {setup ? <p className={'text-sm '+theme.textSoft}>Start by adding suppliers and materials, finished products and contractors. Start with the first lot you receive.</p> :
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">{metrics.map(([label,value,detail,accent])=><div key={label} className={'min-w-0 rounded-xl border-l-2 p-3 '+accent+' '+theme.subtleBg}><p className={'text-xs font-semibold '+theme.textMuted}>{label}</p><strong className="text-2xl tabular-nums">{value}</strong><p className={'text-[11px] '+theme.textSoft}>{detail}</p></div>)}</div>}
    </section>
    {(billing || production || haziri) && <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
      {billing&&<><button type="button" className={action} onClick={()=>onStartBill('GST')}><FilePlus2 size={15}/>GST Bill</button><button type="button" className={action} onClick={()=>onStartBill('NON_GST')}><FilePlus2 size={15}/>Challan</button></>}
      {production&&<button type="button" className={action} onClick={()=>onNavigate('production')}><Factory size={15}/>Press Log</button>}
      {haziri&&<button type="button" className={action} onClick={()=>onNavigate('workforce')}><ClipboardCheck size={15}/>Mark Haziri</button>}
    </nav>}
    <section className={card}>
      <h3 className="font-black">Needs attention</h3>
      {!alerts.length ? <p className={'mt-2 text-sm '+theme.textSoft}>{setup?'No factory entries yet.':'No pending checks in the records you can see.'}</p> :
        <ul className="mt-2 divide-y divide-stone-300/30">{alerts.map(a=><li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={a.label}><span>{a.label}</span>{open(a.to,a.button)}</li>)}</ul>}
    </section>
    {billing && <section className={card}>
      <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-black">Money at a glance</h3>{accounts&&open('accounts','Accounts')}</div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-sm">
        <div><dt className={theme.textMuted}>Invoiced today</dt><dd className="font-bold">{money(invoices.filter(b=>day(b.date)===today).reduce((s,b)=>s+num(b.grandTotal),0))}</dd></div>
        <div><dt className={theme.textMuted}>To receive</dt><dd className="font-bold">{money((data.parties || []).reduce((s,p)=>s+num(p.balance),0))}</dd></div>
        {accounts&&<div><dt className={theme.textMuted}>To pay suppliers</dt><dd className="font-bold">{money((data.suppliers || []).reduce((s,p)=>s+num(p.payableBalance),0))}</dd></div>}
      </dl><p className={'mt-2 text-xs '+theme.textSoft}>Bills and money received are different. Check Accounts for the full ledger.</p>
    </section>}
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {dispatch&&<section className={card}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-black">Recent dispatches</h3>{open('dispatch','Dispatch register')}</div>
      {!dispatchRows.length?<p className={'mt-3 text-sm '+theme.textSoft}>No recorded shipments yet.</p>:<ul className="mt-2 divide-y divide-stone-300/30">{dispatchRows.map(r=><li className="flex items-start justify-between gap-2 py-2 text-sm" key={r.id}><div className="min-w-0"><p className="break-words font-semibold">{r.number || 'Shipment'}{r.partyName?' · '+r.partyName:''}</p><p className={'text-xs '+theme.textMuted}>{[day(r.when),r.vehicleNo].filter(Boolean).join(' · ')}</p></div><span className="shrink-0 text-xs">{r.status==='DELIVERED'?'Delivered':r.status==='DISPATCHED'?'On the way':r.status}</span></li>)}</ul>}</section>}
      {(production || jobs)&&<section className={card}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-black">Recent press activity</h3>{jobs ? open('contractor','Contractor jobs') : open('production','Press register')}</div>
      {!pressRows.length?<p className={'mt-3 text-sm '+theme.textSoft}>No recorded press activity yet.</p>:<ul className="mt-2 divide-y divide-stone-300/30">{pressRows.map(r=><li className="py-2 text-sm" key={r.id || r.batchNo}><strong className="break-words">{r.title}{r.owner?' · '+r.owner:''}</strong><p className={'text-xs '+theme.textMuted}>{[day(r.when),r.detail].filter(Boolean).join(' · ')}</p></li>)}</ul>}</section>}
    </div>
  </div>;
}

