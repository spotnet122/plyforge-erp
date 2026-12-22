import test from 'node:test';
import assert from 'node:assert/strict';
import {assertStockAvailableOnDate} from '../src/utils/registers.js';

const product = {id:'door',name:'Door',sheetStock:10,openingStock:0,createdOn:'2026-12-18'};
const initial = {
 finishedProducts:[product],
 productionBatches:[{productId:'door',date:'2026-12-22',aGradeSheets:10}],
 bills:[],stockAdjustments:[]
};
test('outgoing stock cannot be dated before the first production',()=>{
 assert.throws(()=>assertStockAvailableOnDate(initial,'2026-12-18',{door:2}),/available on 2026-12-18/);
 assert.doesNotThrow(()=>assertStockAvailableOnDate(initial,'2026-12-22',{door:2}));
});
test('earlier sale cannot cause later day negative closing despite more stock now',()=>{
 const data={...initial,finishedProducts:[{...product,sheetStock:12,openingStock:5}],bills:[{billNumber:'GST1',date:'2026-12-20',items:[{productId:'door',qty:3}]}]};
 assert.throws(()=>assertStockAvailableOnDate(data,'2026-12-18',{door:3}),/available on 2026-12-20/);
 assert.doesNotThrow(()=>assertStockAvailableOnDate(data,'2026-12-18',{door:2}));
});
test('legacy undated stock may be allocated without inventing dated stock',()=>{
 const data={...initial,finishedProducts:[{id:'door',name:'Door',sheetStock:15}]};
 assert.doesNotThrow(()=>assertStockAvailableOnDate(data,'2026-12-18',{door:5}));
 assert.throws(()=>assertStockAvailableOnDate(data,'2026-12-18',{door:6}),/available/);
 assert.throws(()=>assertStockAvailableOnDate(data,'2026-02-30',{door:1}),/valid/);
});
