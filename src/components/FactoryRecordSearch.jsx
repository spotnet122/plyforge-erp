import React, { useState } from 'react';
import { Search } from 'lucide-react';
const empty = { kind:'lots', q:'', party:'', status:'', from:'', to:'' };
const states = { lots:['RECEIVED','DRY_READY','ISSUED'], jobs:['ISSUED','RECEIVED','APPROVED','SETTLED'], actions:['OPEN','DONE'], sales:['UNPAID','PAID','PARTIAL','VOID'] };
export default function FactoryRecordSearch({ theme, connected }) {
  const [filters,setFilters] = useState(empty), [result,setResult]=useState(null), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const [last,setLast]=useState(empty);
  const field='w-full rounded-xl border border-stone-400/30 px-3 py-2 text-sm '+theme.inputBg;
  async function run(query,page) {
    setBusy(true);setError('');
    try {
      const params=new URLSearchParams({...query,page:String(page)});
      const response=await fetch('/api/factory/records?'+params,{credentials:'include',cache:'no-store'});
      const data=await response.json();
      if(!response.ok || !Array.isArray(data.records)) throw new Error(data?.error || 'Could not query saved records.');
      setLast(query);setResult(data);
    } catch(e) { setResult(null);setError(e.message||'Could not query saved records.'); }
    finally { setBusy(false); }
  }
  return <section className={theme.cardBg+' mt-6 min-w-0 rounded-2xl p-4 sm:p-5 space-y-3'}>
    <h3 className="flex items-center gap-2 text-sm font-black"><Search size={17}/> Saved factory records</h3>
    <p className={'text-xs '+theme.textMuted}>Search the records actually saved in D1. Recently entered changes appear after server sync.</p>
    {!connected ? <p className="text-sm">D1 search becomes available in the signed-in Worker, not in the offline demo.</p> :
    <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" onSubmit={e=>{e.preventDefault();run(filters,1);}}>
      <label className="text-xs">Register<select className={field} value={filters.kind} onChange={e=>setFilters({...filters,kind:e.target.value,status:''})}><option value="lots">Purchase lots</option><option value="jobs">Contractor jobs</option><option value="sales">Sale / quote records</option><option value="actions">CEO actions</option></select></label>
      <label className="text-xs">Search<input className={field} value={filters.q} maxLength={100} onChange={e=>setFilters({...filters,q:e.target.value})} placeholder="Reference, party, name"/></label>
      <label className="text-xs">Party / owner<input className={field} value={filters.party} maxLength={100} onChange={e=>setFilters({...filters,party:e.target.value})} /></label>
      <label className="text-xs">Status<select className={field} value={filters.status} onChange={e=>setFilters({...filters,status:e.target.value})}><option value="">All statuses</option>{states[filters.kind].map(x=><option key={x}>{x}</option>)}</select></label>
      <label className="text-xs">From<input type="date" className={field} value={filters.from} onChange={e=>setFilters({...filters,from:e.target.value})}/></label>
      <label className="text-xs">To<input type="date" className={field} value={filters.to} onChange={e=>setFilters({...filters,to:e.target.value})}/></label>
      <button className="rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 self-end" disabled={busy}>{busy?'Searching…':'Search records'}</button>
    </form>}
    {error&&<p role="alert" className="text-xs text-rose-700">{error}</p>}
    {result&&<><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr>{['Date','Reference','Party / owner','Name / note','Status'].map(x=><th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{result.records.map((x,i)=><tr key={i} className="border-t">{['date','reference','party','name','status'].map(k=><td key={k} className="p-2">{x[k]||'—'}</td>)}</tr>)}</tbody></table></div>{!result.records.length&&<p className="text-xs">No saved records match.</p>}<div className="flex items-center gap-3 text-xs"><button type="button" disabled={busy||result.page<2} className="underline disabled:opacity-40" onClick={()=>run(last,result.page-1)}>Previous</button><span>Page {result.page}</span><button type="button" disabled={busy||!result.hasMore} className="underline disabled:opacity-40" onClick={()=>run(last,result.page+1)}>Next</button></div></>}
  </section>;
}
