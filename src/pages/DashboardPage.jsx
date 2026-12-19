import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, ChevronLeft, ChevronRight, ClipboardCheck, Factory, FilePlus2, Layers, Pause, Play, Receipt, Truck, Users } from 'lucide-react';
import { fmtINR, todayISO } from '../utils/plywoodMath';
import woodGrain from '../assets/plyforge-grain.svg';
import { analyzeFactory } from '../utils/factoryInsights.js';

const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const day = value => String(value || '').slice(0, 10);
const has = (role, allowed) => allowed.split(' ').includes(role);
const recent = rows => [...rows].sort((a,b) => String(b.when || '').localeCompare(String(a.when || ''))).slice(0,5);

function AttentionStrip({ alerts, theme, onNavigate, card }) {
  const track = useRef(null);
  const hovered = useRef(false);
  const [paused, setPaused] = useState(false);
  const move = (direction, automatic = false) => {
    const el = track.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 3) return;
    const step = (el.firstElementChild?.getBoundingClientRect().width || el.clientWidth) + 8;
    const next = direction === 1 ? (el.scrollLeft >= max - 3 ? 0 : Math.min(el.scrollLeft + step, max))
      : (el.scrollLeft <= 3 ? max : Math.max(0, el.scrollLeft - step));
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (automatic && reduce) return;
    el.scrollTo({left:next, behavior:reduce ? 'auto' : 'smooth'});
  };
  useEffect(() => {
    if (paused || alerts.length < 2) return;
    const timer = window.setInterval(() => {
      const el = track.current;
      if (el && !document.hidden && !hovered.current && !el.contains(document.activeElement)) move(1, true);
    }, 5600);
    return () => window.clearInterval(timer);
  }, [paused, alerts.length]);
  return <section className={card} aria-label="Needs attention">
    <div className="flex items-center justify-between gap-3">
      <h3 className="flex min-w-0 items-center gap-2 text-sm font-black"><AlertTriangle size={17} className="shrink-0 text-amber-600"/> Needs attention</h3>
      {alerts.length>2&&<div className="flex shrink-0 gap-1">
        <button className="rounded-md border border-stone-400/35 p-1.5 hover:bg-amber-500/15" type="button" aria-label="Previous alerts" onClick={()=>move(-1)}><ChevronLeft size={15}/></button>
        <button className="rounded-md border border-stone-400/35 p-1.5 hover:bg-amber-500/15" type="button" aria-label={paused?'Start automatic alerts':'Pause automatic alerts'} onClick={()=>setPaused(!paused)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button>
        <button className="rounded-md border border-stone-400/35 p-1.5 hover:bg-amber-500/15" type="button" aria-label="Next alerts" onClick={()=>move(1)}><ChevronRight size={15}/></button>
      </div>}
    </div>
    {!alerts.length ? <p className={'mt-2 text-sm '+theme.textSoft}>No pending alerts in the available records.</p> :
      <div ref={track} onPointerEnter={()=>{hovered.current=true;}} onPointerLeave={()=>{hovered.current=false;}} className="mt-3 flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin]" aria-label="Alert cards">
        {alerts.map((a,i)=><article key={a.label} className={'flex min-w-0 shrink-0 snap-start flex-col justify-between gap-2 rounded-xl border-l-2 px-3 py-2 '+(i%2===0?'border-amber-500 bg-amber-500/10':'border-rose-500 bg-rose-500/10')} style={{flexBasis:'calc((100% - 8px) / 2)'}}>
          <p className="break-words text-xs font-bold sm:text-sm">{a.label}</p>
          <button type="button" className="self-start rounded px-0.5 text-xs font-extrabold text-amber-700 underline underline-offset-2 dark:text-amber-300" onClick={()=>onNavigate(a.to)}>{a.button}</button>
        </article>)}
      </div>}
  </section>;
}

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
    shipments.set(row.id,{...row,partyName:bill.partyName,billId:bill.id});
  }
  const shipmentRows = [...shipments.values()].filter(row=>row.status !== 'CANCELLED');
  const dispatchRows = recent(shipmentRows.map(row=>({...row,when:row.date || row.dispatchedOn})));
  const linkedJobs = new Set(work.filter(job=>job.pressRuns?.length).map(job=>job.id));
  const pressIds = new Set(work.flatMap(job=>(job.pressRuns || []).map(run=>run.id)).filter(Boolean));
  const linkedRuns = work.flatMap(job=>(job.pressRuns || []).map(run=>({
    ...run, when:run.start || run.date, owner:job.contractorName || job.number, jobId:job.id,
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
  const shiftPlans = owner ? (data.ceoShiftPlans || []).filter(p=>day(p.date)===today) : [];
  const pressCount = linkedRuns.filter(r=>day(r.when)===today).length;
  const manualCount = manualBatches.filter(r=>day(r.date)===today).length;
  const shippedToday = shipmentRows.filter(r=>day(r.date || r.dispatchedOn)===today);
  const sentPieces = shippedToday.reduce((sum,row)=>sum+(row.items || []).reduce((n,x)=>n+num(x.qty),0),0);
  const shiftName = { DAY:'Day shift', NIGHT:'Night shift', OTHER:'Other shift' };
  const money = value=>fmtINR(num(value));
  const purchasedToday = canSeeLots ? lots.filter(l=>day(l.date)===today) : [];
  const wetLots = canSeeLots ? lots.filter(l=>num(l.qty)>0 && !l.drying && /timber|veneer|wood/i.test((raw.find(x=>x.id===l.rawId)?.category || '')+' '+(raw.find(x=>x.id===l.rawId)?.name || l.rawName || ''))) : [];
  const soldToday = billing ? invoices.filter(b=>day(b.date)===today) : [];
  const saleTotal = soldToday.reduce((sum,b)=>sum+num(b.grandTotal),0);
  const salePieces = soldToday.reduce((sum,b)=>sum+(b.items || []).reduce((n,o)=>n+num(o.qty),0),0);
  const roster = haziri ? (data.employees || []).filter(e=>e.active !== false).map(e=>({ name:e.name, mark:data.attendance?.[e.id+'__'+today]?.status })) : [];
  const present = roster.filter(e=>['P','HD'].includes(e.mark)), absent = roster.filter(e=>e.mark==='A'), unmarked = roster.filter(e=>!e.mark);
  const issuedToday = work.filter(j=>day(j.date)===today);
  const names = rows => rows.slice(0,3).map(x=>x.name).filter(Boolean).join(', ')+(rows.length>3 ? ' +' + (rows.length-3) : '');
  const finance = useMemo(()=>accounts ? analyzeFactory(data,today,{fromDate:today,toDate:today}).metrics : null,[data,today,accounts]);
  const completeCost = !!finance && num(finance.salesExTax)>0 && Math.abs(num(finance.salesExTax)-num(finance.costCoverage))<0.01;
  const datedBills = billing ? invoices.filter(b=>day(b.dueDate)===today) : [];
  const plannedReceipts = datedBills.reduce((sum,b)=>{
    const credits=(data.creditNotes||[]).filter(c=>c.status!=='VOID' && (c.origBillId===b.id || c.origBillNumber===b.billNumber)).reduce((total,c)=>total+num(c.grandTotal),0);
    return sum+Math.max(0,num(b.grandTotal)-num(b.paidAmount)-credits);
  },0);
  const recordedRefunds = accounts ? (data.customerRefunds || []).filter(p=>day(p.date)===today).reduce((sum,p)=>sum+num(p.amount),0) : 0;
  const jobRows = issued.filter(j=>(j.materials || []).length).slice(0,3);
  const expectedOutput = job => {
    const qty = job.expectedOutputQty;
    return qty != null && qty !== '' && Number.isFinite(Number(qty)) ? String(qty)+' pieces' : 'Not recorded';
  };
  const card = theme.cardBg+' min-w-0 rounded-2xl border border-stone-400/20 p-4';
  const action = 'inline-flex min-h-10 items-center gap-2 rounded-xl border border-stone-400/30 px-3 py-2 text-xs font-bold hover:border-teal-500 focus-visible:outline-2 focus-visible:outline-teal-600';
  const open = (id,label,detail)=> <button type="button" onClick={()=>onNavigate(id,detail)} className={action}>{label}<ArrowUpRight size={13}/></button>;
  const metrics = [
    billing && ['Billed today',money(invoices.filter(b=>day(b.date)===today).reduce((sum,b)=>sum+num(b.grandTotal),0)),'Before any collections', 'border-indigo-600','bg-indigo-100 text-indigo-700', Receipt],
    (canSeeLots || inventory) && ['Dry material ready',canSeeLots ? ready.length : '—',canSeeLots ? 'Lots with stock left' : 'Lot balance unavailable for this role','border-blue-500','bg-blue-100 text-blue-700', Layers],
    (production || jobs) && ['Good pieces today',acceptedToday,'Checked in and ready for stock','border-emerald-600','bg-emerald-100 text-emerald-700', Factory],
    jobs && ['Jobs to check',qc.length,'Received, not yet cleared','border-amber-500','bg-amber-100 text-amber-800', ClipboardCheck],
    !jobs && dispatch && ['On the way',shipmentRows.filter(r=>r.status==='DISPATCHED').length,'Sent, delivery not confirmed','border-amber-500','bg-amber-100 text-amber-800', Truck],
    !jobs && haziri && ['Workforce','Open','Review attendance','border-amber-500','bg-amber-100 text-amber-800',Users],
  ].filter(Boolean).slice(0,4);
  const metricLinks = {
    'Billed today': ['billing','register'],
    'Dry material ready': production ? ['production','raw'] : ['stock'],
    'Good pieces today': jobs ? ['contractor'] : ['production','press'],
    'Jobs to check': ['contractor'],
    'On the way': ['dispatch'],
    'Workforce': ['workforce'],
  };
  const alerts = [
    jobs && qc.length>0 && {label:qc.length+' jobs need checking',to:'contractor',button:'Open jobs'},
    jobs && issued.some(j=>j.date && day(j.date)<today) && {label:'Earlier contractor jobs still open',to:'contractor',button:'Review jobs'},
    inventory && low.length>0 && {label:low.length+' raw materials at or below minimum',to:production?'production':'stock',button:'Review stock'},
    dispatch && shipmentRows.some(r=>r.status==='DISPATCHED' && day(r.date) && day(r.date)<today) && {label:'Earlier dispatches still need delivery confirmation',to:'dispatch',button:'Open dispatch'},
  ].filter(Boolean);

  return <div className={'relative isolate space-y-4 rounded-3xl p-1 sm:p-3 '+theme.textMain}>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 rounded-3xl border border-amber-600/10 bg-amber-700/5 bg-repeat opacity-80" style={{backgroundImage:'url('+woodGrain+')',backgroundSize:'460px 280px'}} />
    <section aria-label="Factory today" className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#2c190d] via-[#5c2b12] to-[#b45309] p-4 text-white shadow-lg sm:p-5">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-45" style={{backgroundImage:'url('+woodGrain+')',backgroundSize:'460px 280px'}}/>
      <div className="relative flex min-w-0 flex-col justify-between gap-3 xl:flex-row xl:items-center">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-widest text-amber-200">Factory today <span className="ml-1 font-medium normal-case tracking-normal">• {today}</span></p>
          <h2 className="mt-1 truncate text-lg font-black tracking-tight sm:text-xl">{data.settings?.factoryName || 'SSM Infratech'}</h2>
        </div>
        {(billing||production||haziri)&&<nav aria-label="Quick actions" className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/15 bg-black/15 p-1.5 sm:flex sm:items-center">
          {billing&&<><button type="button" className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 text-xs font-extrabold whitespace-nowrap hover:bg-indigo-400" onClick={()=>onStartBill('GST')}><FilePlus2 size={15}/> GST Bill</button><button type="button" className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-extrabold whitespace-nowrap text-zinc-950 hover:bg-amber-300" onClick={()=>onStartBill('NON_GST')}><FilePlus2 size={15}/> Challan</button></>}
          {production&&<button type="button" className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-extrabold whitespace-nowrap text-zinc-950 hover:bg-emerald-400" onClick={()=>onNavigate('production','press')}><Factory size={15}/> Press Log</button>}
          {haziri&&<button type="button" className="flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 text-xs font-extrabold whitespace-nowrap hover:bg-white/25" onClick={()=>onNavigate('workforce')}><ClipboardCheck size={15}/> Mark Haziri</button>}
        </nav>}
      </div>
    </section>
    {setup ? <section className={card}><p className={'text-sm '+theme.textSoft}>No factory records yet. Start by adding suppliers, materials and finished products.</p></section> :
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">{metrics.map(([label,value,detail,accent,iconStyle,Icon])=><button type="button" key={label} onClick={()=>onNavigate(...metricLinks[label])} className={theme.cardBg+' min-w-0 rounded-2xl border-t-4 p-3 text-left transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-teal-700 '+accent}><div className="flex items-start justify-between gap-1.5"><p className={'text-xs font-bold '+theme.textMuted}>{label}</p><div className={'grid h-7 w-7 shrink-0 place-items-center rounded-lg '+iconStyle}><Icon size={15}/></div></div><strong className="block truncate text-xl font-black tabular-nums sm:text-2xl">{value}</strong><p className={'text-[11px] '+theme.textSoft}>{detail}</p></button>)}</div>}
    <section className={card+' border-t-2 border-t-amber-500'} aria-label="Daily Work">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="text-sm font-black">Daily Work</h3><p className={'text-xs '+theme.textMuted}>Today's plan and work recorded so far</p></div>
        {owner&&open('ceo','Open Daily Plan')}
      </div>
      {owner&&<div className={'mb-3 rounded-xl px-3 py-2 '+theme.subtleBg}>
        {shiftPlans.length ? <div className="grid gap-2 sm:grid-cols-2">{shiftPlans.map(p=><div key={p.id} className="min-w-0 text-xs">
          <p className="break-words font-extrabold">{shiftName[p.shift] || p.shift} · {products.find(x=>x.id===p.skuId)?.name || 'Product not set'}</p>
          <p className={theme.textMuted}>{num(p.workerCount)} workers · {num(p.shiftHours)} shift hours · {num(p.pressHours)} press hours</p>
        </div>)}</div> : <p className={'text-xs '+theme.textSoft}>No shift plan entered for today.</p>}
      </div>}
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {jobs&&<div className={theme.subtleBg+' rounded-lg p-2.5'}><dt className={'text-xs '+theme.textMuted}>Jobs in progress</dt><dd className="text-base font-black">{issued.length}</dd><p className={'text-[11px] '+theme.textSoft}>{qc.length} waiting for checks</p></div>}
        {(production||jobs)&&<div className={theme.subtleBg+' rounded-lg p-2.5'}><dt className={'text-xs '+theme.textMuted}>Press work recorded</dt><dd className="text-base font-black">{pressCount} runs</dd><p className={'text-[11px] '+theme.textSoft}>{manualCount} separate batch entries</p></div>}
        {(production||jobs)&&<div className={theme.subtleBg+' rounded-lg p-2.5'}><dt className={'text-xs '+theme.textMuted}>Ready after checking</dt><dd className="text-base font-black">{acceptedToday} pieces</dd><p className={'text-[11px] '+theme.textSoft}>Added to stock today</p></div>}
        {dispatch&&<div className={theme.subtleBg+' rounded-lg p-2.5'}><dt className={'text-xs '+theme.textMuted}>Sent today</dt><dd className="text-base font-black">{shippedToday.length} dispatches</dd><p className={'text-[11px] '+theme.textSoft}>{sentPieces} pieces sent</p></div>}
      </dl>
    </section>
    <AttentionStrip alerts={alerts} theme={theme} onNavigate={onNavigate} card={card} />
    <section className={card} aria-label="Daily factory records">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black">Today's Factory Records</h3><p className={'text-xs '+theme.textMuted}>From the entries already saved</p></div>
      <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
        {canSeeLots&&<div className={theme.subtleBg+' min-w-0 rounded-xl border-l-2 border-blue-500 p-2.5'}><h4 className="text-xs font-extrabold">Purchases</h4><button type="button" className="text-[11px] font-bold underline underline-offset-2" onClick={()=>production?onNavigate('production','suppliers'):onNavigate('stock')}>View records</button><p className="mt-1 text-sm font-black">{purchasedToday.length} receipts · {money(purchasedToday.reduce((sum,l)=>sum+num(l.totalAmt),0))}</p><p className={'break-words text-[11px] '+theme.textMuted}>{purchasedToday.length?purchasedToday.slice(0,2).map(l=>[l.rawName,l.supplierName].filter(Boolean).join(' · ')).join('; '):'Nothing received today'}</p></div>}
        {billing&&<div className={theme.subtleBg+' min-w-0 rounded-xl border-l-2 border-indigo-500 p-2.5'}><h4 className="text-xs font-extrabold">Sales</h4><button type="button" className="text-[11px] font-bold underline underline-offset-2" onClick={()=>onNavigate('billing','register')}>View bills</button><p className="mt-1 text-sm font-black">{money(saleTotal)}</p><p className={'text-[11px] '+theme.textMuted}>{soldToday.length} bills · {salePieces} pieces billed</p></div>}
        {canSeeLots&&<div className={theme.subtleBg+' min-w-0 rounded-xl border-l-2 border-emerald-500 p-2.5'}><h4 className="text-xs font-extrabold">Drying</h4><button type="button" className="text-[11px] font-bold underline underline-offset-2" onClick={()=>jobs?onNavigate('contractor'):onNavigate('production','raw')}>View lots</button><p className="mt-1 text-sm font-black">{ready.length} dry lots ready</p><p className={'text-[11px] '+theme.textMuted}>{wetLots.length} wood / veneer lots without a drying entry</p></div>}
        {haziri&&<div className={theme.subtleBg+' min-w-0 rounded-xl border-l-2 border-amber-500 p-2.5'}><h4 className="text-xs font-extrabold">Attendance</h4><button type="button" className="text-[11px] font-bold underline underline-offset-2" onClick={()=>onNavigate('workforce')}>Open attendance</button><p className="mt-1 text-sm font-black">{present.length} in · {absent.length} absent · {unmarked.length} not marked</p>{unmarked.length>0&&<p className={'break-words text-[11px] '+theme.textMuted}>Not marked: {names(unmarked)}</p>}{absent.length>0&&<p className={'break-words text-[11px] '+theme.textMuted}>Absent: {names(absent)}</p>}{present.length>0&&<p className={'break-words text-[11px] '+theme.textMuted}>In: {names(present)}</p>}</div>}
      </div>
      {jobs&&<div className="mt-4 border-t border-stone-400/20 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-xs font-extrabold">Contractor Work</h4>{open('contractor','All jobs')}</div>
        <p className={'mt-1 text-xs '+theme.textMuted}>{issuedToday.length} jobs received material today</p>
        {jobRows.length ? <ul className="mt-2 grid gap-2 sm:grid-cols-3">{jobRows.map(j=><li key={j.id} className={theme.subtleBg+' min-w-0 rounded-lg p-2 text-xs'}><button type="button" className="break-words text-left font-black underline underline-offset-2" onClick={()=>onNavigate('contractor',j.id)}>{j.contractorName || 'Contractor'} · {j.number}</button><p className={'mt-1 break-words '+theme.textSoft}>{j.materials.slice(0,2).map(m=>[m.qty,m.unit,m.name].filter(x=>x!=null&&x!=='').join(' ')).join(' · ')}{j.materials.length>2?' + more':''}</p><p className={'text-[11px] '+theme.textMuted}>{(j.pressRuns||[]).reduce((sum,r)=>sum+num(r.goodQty),0)} pieces logged · End-of-day promise: {expectedOutput(j)}</p></li>)}</ul>
          : <p className={'mt-2 text-xs '+theme.textMuted}>No open material issues.</p>}
      </div>}
    </section>
    {billing && <section className={card}>
      <div className="mb-2 flex items-center justify-between gap-2"><h3 className="font-black">Money at a glance</h3>{accounts&&open('accounts','Accounts')}</div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-sm">
        <div><dt className={theme.textMuted}>Invoiced today</dt><dd className="font-bold">{money(invoices.filter(b=>day(b.date)===today).reduce((s,b)=>s+num(b.grandTotal),0))}</dd></div>
        <div><dt className={theme.textMuted}>To receive</dt><dd className="font-bold"><button type="button" className="underline underline-offset-2" onClick={()=>onNavigate('billing','khata')}>{money((data.parties || []).reduce((s,p)=>s+num(p.balance),0))}</button></dd></div>
        {accounts&&<div><dt className={theme.textMuted}>To pay suppliers</dt><dd className="font-bold">{money((data.suppliers || []).reduce((s,p)=>s+num(p.payableBalance),0))}</dd></div>}
        {accounts&&<div><dt className={theme.textMuted}>Estimated gross result</dt><dd className="font-bold">{completeCost ? money(finance.estimatedGrossMargin) : 'Not enough cost data'}</dd></div>}
        {accounts&&<div><dt className={theme.textMuted}>Money recorded in today</dt><dd className="font-bold">{money(finance?.cashIn)}</dd></div>}
        {accounts&&<div><dt className={theme.textMuted}>Recorded refunds today</dt><dd className="font-bold">{money(recordedRefunds)}</dd></div>}
        {billing&&<div><dt className={theme.textMuted}>Collections due today</dt><dd className="font-bold">{datedBills.length ? money(plannedReceipts) : 'No due dates recorded for today'}</dd></div>}
      </dl><p className={'mt-2 text-xs '+theme.textSoft}>Bills, received cash and dues are separate. Collections due use recorded due dates; verify the ledger before collecting. The gross estimate is not final profit or bank balance.</p>
    </section>}
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {dispatch&&<section className={card}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-black">Recent dispatches</h3>{open('dispatch','Dispatch register')}</div>
      {!dispatchRows.length?<p className={'mt-3 text-sm '+theme.textSoft}>No recorded shipments yet.</p>:<ul className="mt-2 divide-y divide-stone-300/30">{dispatchRows.map(r=><li className="flex items-start justify-between gap-2 py-2 text-sm" key={r.id}><div className="min-w-0"><button type="button" className="break-words text-left font-semibold underline underline-offset-2" onClick={()=>onNavigate('dispatch',r.billId)}>{r.number || 'Shipment'}{r.partyName?' · '+r.partyName:''}</button><p className={'text-xs '+theme.textMuted}>{[day(r.when),r.vehicleNo].filter(Boolean).join(' · ')}</p></div><span className="shrink-0 text-xs">{r.status==='DELIVERED'?'Delivered':r.status==='DISPATCHED'?'On the way':r.status}</span></li>)}</ul>}</section>}
      {(production || jobs)&&<section className={card}><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-black">Recent press activity</h3>{jobs ? open('contractor','Contractor jobs') : open('production','Press register')}</div>
      {!pressRows.length?<p className={'mt-3 text-sm '+theme.textSoft}>No recorded press activity yet.</p>:<ul className="mt-2 divide-y divide-stone-300/30">{pressRows.map(r=><li className="py-2 text-sm" key={r.id || r.batchNo}><button type="button" className="break-words text-left font-bold underline underline-offset-2" onClick={()=>r.jobId&&jobs?onNavigate('contractor',r.jobId):production?onNavigate('production','press'):onNavigate('contractor')}>{r.title}{r.owner?' · '+r.owner:''}</button><p className={'text-xs '+theme.textMuted}>{[day(r.when),r.detail].filter(Boolean).join(' · ')}</p></li>)}</ul>}</section>}
    </div>
  </div>;
}

