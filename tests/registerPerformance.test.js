import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {paginateRegister} from '../src/utils/registerPagination.js';
import {dueFor,creditTotalsByBill,applyReceipt} from '../src/utils/finance.js';
test('50-row register pages keep every record, clamp after deletion, and preserve complete totals',()=>{
 const data=Array.from({length:10003},(_,i)=>({id:i,amount:1}));
 const all=[];for(let page=1;page<=201;page++)all.push(...paginateRegister(data,page).rows);
 assert.deepEqual(all,data);
 assert.deepEqual(paginateRegister(data,201).rows,data.slice(10000));
 assert.equal(paginateRegister(data.slice(0,17),201).page,1);
 assert.equal(paginateRegister([],3).total,0);
});
test('indexed credit balances preserve exact amounts and reduce repeat scanning over large history',()=>{
 const n=Number(process.env.PLYFORGE_BENCHMARK_ROWS || 2000);
 const bills=Array.from({length:n},(_,i)=>({id:'b'+i,billNumber:'GST-'+i,partyId:'p',status:i%31===0?'VOID':'PARTIAL',grandTotal:113.75,paidAmount:10.02,date:'2026-12-01'}));
 const creditNotes=bills.flatMap(b=>[0,1].map(i=>({origBillNumber:b.billNumber,grandTotal:i?4.31:5.02,status:i&&b.status==='VOID'?'VOID':'PAID'})));
 const state={bills,creditNotes,parties:[{id:'p',balance:1000000}]};
 const before=performance.now(),legacy=bills.map(b=>dueFor(state,b)),legacyMs=performance.now()-before;
 const start=performance.now(),index=creditTotalsByBill(creditNotes),fast=bills.map(b=>dueFor(state,b,index)),indexedMs=performance.now()-start;
 assert.deepEqual(fast,legacy);
 const result=applyReceipt(state,'p',50);
 assert.equal(result.allocations.reduce((n,x)=>n+x.amount,0),50);
 console.log(n+' bills/'+(2*n)+' credit notes exact due calculation: '+legacyMs.toFixed(1)+'ms legacy vs '+indexedMs.toFixed(1)+'ms indexed');
});
