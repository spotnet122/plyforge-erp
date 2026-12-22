import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';
import { todayISO } from '../src/utils/plywoodMath.js';
import * as payroll from '../src/utils/reconciliation.js';
test('payroll prevents duplicate periods and excessive advance deductions', () => {
  const store = new FactoryStore();
  const emp = store.getState().employees[0];
const date=todayISO()
 const month=date.slice(0,7)
 const from=month+'-01'
 const to=new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).toISOString().slice(0,10)
 const {wages}=payroll
 const {days,otHours,gross}=wages(store.data,emp,from,to)
 const input={empId:emp.id,periodLabel:'Test period',from,to,daysWorked:days,otHours,grossEarned:gross,advanceDeducted:0}
 assert.throws(()=>store.settlePayroll({...input,advanceDeducted:emp.advanceBalance+1}),/valid payroll/)
 store.settlePayroll(input)
 assert.throws(()=>store.settlePayroll(input),/No unpaid|already been paid/)




  assert.throws(() => store.setAttendance({ empId: emp.id, date: todayISO(), status: 'P', otHours: 25 }), /overtime/);
});

test('voided expenses remain in history and leave active totals', () => {
  const store = new FactoryStore();
  const original = store.getState().expenses[0];
  assert.throws(() => store.deleteExpense(original.id, ''), /reason/);
  store.deleteExpense(original.id, 'Duplicate receipt');
  assert.equal(store.getState().expenses.find((item) => item.id === original.id).status, 'VOID');
  assert.equal(store.getState().expenses.length, 3);
});
