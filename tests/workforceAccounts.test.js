import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';
import { todayISO } from '../src/utils/plywoodMath.js';

test('payroll prevents duplicate periods and excessive advance deductions', () => {
  const store = new FactoryStore();
  const emp = store.getState().employees[0];
  const input = { empId: emp.id, periodLabel: 'Test period', daysWorked: 6, otHours: 2,
    grossEarned: 5000, advanceDeducted: 100 };
  assert.throws(() => store.settlePayroll({ ...input, advanceDeducted: emp.advanceBalance + 1 }), /valid payroll/);
  store.settlePayroll(input);
  assert.throws(() => store.settlePayroll(input), /already been paid/);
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
