import React, {useEffect,useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';

import {paginateRegister,REGISTER_PAGE_SIZE} from '../utils/registerPagination.js';
export function useRegisterPagination(rows,resetKey='',pageSize=REGISTER_PAGE_SIZE) {
  const [selection,setSelection]=useState({key:resetKey,page:1});
  useEffect(()=>setSelection({key:resetKey,page:1}),[resetKey]);
  const result=paginateRegister(rows,selection.key===resetKey?selection.page:1,pageSize);
  return {...result,setPage:page=>setSelection({key:resetKey,page})};
}
export function RegisterPagination({pagination:p,theme}) {
  if (p.pages<=1) return null;
  const button='inline-flex items-center gap-1 px-3 py-1.5 rounded-lg font-bold border border-current/15 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';
  return <nav aria-label="Register pages" className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs border-t border-current/10 ${theme.textSoft||''}`}>
    <span>{p.start+1}–{p.end} of {p.total} records</span>
    <div className="flex items-center gap-2">
      <button type="button" className={button} onClick={()=>p.setPage(p.page-1)} disabled={p.page===1}><ChevronLeft size={14}/> Previous</button>
      <span className="tabular-nums">{p.page} / {p.pages}</span>
      <button type="button" className={button} onClick={()=>p.setPage(p.page+1)} disabled={p.page===p.pages}>Next <ChevronRight size={14}/></button>
    </div>
  </nav>;
}
