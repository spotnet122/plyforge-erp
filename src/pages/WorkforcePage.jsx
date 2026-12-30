import EntryDialog from '../components/EntryDialog.jsx';
import { payWindow, wages } from '../utils/reconciliation.js';
import { Crew } from '../components/Operations.jsx';
import React, { useEffect, useMemo, useState } from 'react';
import { Users, CheckCircle2, HandCoins, Wallet, Plus, Printer, Calendar } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { currentMonthISO, fmtINR, todayISO } from '../utils/plywoodMath';
import { analyzeManpowerAndDemand } from '../utils/ceoIntelligence';
import { correctionState } from '../utils/workforceAudit.js';

export default function WorkforcePage({ data, theme, activeRole = 'OPERATOR', onPreviewPayslip, showToast }) {
  const [subTab, setSubTab] = useState('haziri');
  const [attDate, setAttDate] = useState(todayISO());
  const [payFilter, setPayFilter] = useState('ALL');
  const [payMonth, setPayMonth] = useState(currentMonthISO());

  const [entryError, setEntryError] = useState('');
  const [showAddEmp, setShowAddEmp] = useState(false);
  const [newEmp, setNewEmp] = useState({
    name: '',
    phone: '',
    role: 'Press Operator',
    department: 'Pressing',
    payType: 'DAILY',
    basePay: '600',
    otRatePerHr: '75',
  });

  const [advForm, setAdvForm] = useState({
    empId: data.employees[0]?.id || '',
    amount: '',
    mode: 'Cash',
    date: todayISO(),
    note: 'Weekly Kharchi / Advance',
  });

  const [settleModal, setSettleModal] = useState(null);
  const [settleForm, setSettleForm] = useState({
    periodLabel: `Month (${currentMonthISO()})`,
    daysWorked: '26',
    otHours: '0',
    grossEarned: '0',
    advanceDeducted: '0',
    mode: 'Cash',
  });

  const manpower = useMemo(() => analyzeManpowerAndDemand(data, attDate), [data, attDate]);
  const employees = useMemo(() => {
    return data.employees.filter((e) => payFilter === 'ALL' || e.payType === payFilter);
  }, [data.employees, payFilter]);

  useEffect(() => {
    if ((!advForm.empId || !data.employees.some((e) => e.id === advForm.empId)) && data.employees.length > 0) {
      setAdvForm((prev) => ({ ...prev, empId: data.employees[0].id }));
    }
  }, [data.employees, advForm.empId]);

  const getMonthAttendanceSummary = (emp) => {
    const period = payWindow(emp, attDate || todayISO(), payMonth || currentMonthISO());
    return { ...wages(data, emp, period.from, period.to), ...period };
  };
  const attempt = (fn) => {
    try {
      return fn();
    } catch (err) {
      showToast(err.message, true);
    }
  };
  const handleMarkAllPresent = () =>
    attempt(() => {
      const count = factoryStore.markUnmarkedPresent({ empIds: employees.map((e) => e.id), date: attDate });
      showToast(count + ' unmarked workers added to the save queue.');
    });

  const handleGiveAdvance = (e) => {
    e.preventDefault();
    if (!advForm.empId || Number(advForm.amount) <= 0) {
      showToast('Select a worker and enter a positive advance amount.');
      return;
    }
    try {
      factoryStore.recordAdvance(advForm);
      const emp = data.employees.find((x) => x.id === advForm.empId);
      showToast(`Recorded ${fmtINR(advForm.amount)} Kharchi Advance for ${emp?.name}`);
      setAdvForm({ ...advForm, amount: '' });
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const openSettleModal = (emp) => {
    const marked = getMonthAttendanceSummary(emp);
    if (!marked.days) return showToast('No unpaid shifts for this period.', true);
    const { days: defaultDays, otHours: defaultOt, gross } = marked;

    const deduct = Math.min(Number(emp.advanceBalance || 0), gross);

    setSettleModal(emp);
    setSettleForm({
      from: marked.from,
      to: marked.to,
      periodLabel: marked.from + ' – ' + marked.to,
      shifts: marked.shifts,
      daysWorked: String(defaultDays),
      otHours: String(defaultOt),
      grossEarned: String(gross),
      advanceDeducted: String(deduct),
      mode: emp.payType === 'MONTHLY' ? 'Bank / UPI' : 'Cash',
    });
  };

  const handleConfirmSettlement = (e) => {
    e.preventDefault();
    if (!settleModal) return;
    try {
      const payout = factoryStore.settlePayroll({
        empId: settleModal.id,
        periodLabel: settleForm.periodLabel,
        from: settleForm.from,
        to: settleForm.to,
        daysWorked: Number(settleForm.daysWorked),
        otHours: Number(settleForm.otHours),
        grossEarned: Number(settleForm.grossEarned),
        advanceDeducted: Number(settleForm.advanceDeducted),
        mode: settleForm.mode,
      });
      showToast(`Settled ${settleModal.name} — Net: ${fmtINR(payout.netPaid)}`);
      setSettleModal(null);
      if (payout) onPreviewPayslip(payout);
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleAddWorker = (e) => {
    e.preventDefault();
    if (!newEmp.name.trim()) return setEntryError('Enter the staff member’s name.');
    try {
      factoryStore.addEmployee(newEmp);
      showToast(`Added "${newEmp.name}" (${newEmp.payType})`);
      setShowAddEmp(false);
      setNewEmp({ name: '', phone: '', role: 'Press Operator', department: 'Pressing', payType: 'DAILY', basePay: '600', otRatePerHr: '75' });
    } catch (err) {
      setEntryError(err.message);
    }
  };

  const totalPendingAdv = data.employees.reduce((a, e) => a + Number(e.advanceBalance || 0), 0);

  return (
    <div className="space-y-3.5 animate-enter">
      <Crew data={data} theme={theme} showToast={showToast} />
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-2 rounded-xl bg-cyan-100 text-cyan-700 shrink-0">
              <Users className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className={`text-base sm:text-lg font-black truncate ${theme.textMain}`}>Workforce &amp; Payroll</h2>
              <p className={`text-[11px] truncate ${theme.textMuted}`}>Daily Haziri, Kharchi Advances &amp; Monthly Salaries</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setEntryError('');
              setShowAddEmp(true);
            }}
            className="sm:hidden px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-extrabold flex items-center gap-1 shadow whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Staff
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
          <div className="grid grid-cols-3 sm:flex items-center gap-1 p-1 rounded-xl bg-cyan-950/10 border border-cyan-500/20 w-full sm:w-auto">
            {[
              { id: 'haziri', label: 'Haziri' },
              { id: 'advance', label: `Kharchi (${fmtINR(totalPendingAdv)})` },
              { id: 'payroll', label: 'Salary Slips' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-2 sm:px-3 py-1.5 rounded-lg text-[10px] sm:text-[11px] font-extrabold text-center whitespace-nowrap truncate cursor-pointer ${
                  subTab === t.id ? 'bg-cyan-600 text-white shadow' : `${theme.textSoft}`
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setEntryError('');
              setShowAddEmp(true);
            }}
            className="hidden sm:flex px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-extrabold items-center gap-1 shadow whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Staff
          </button>
        </div>
      </div>

      {/* Manpower Productivity & Demand Strip */}
      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4 text-xs">
        <div className={`${theme.cardBg} rounded-xl p-2.5`}>
          <div className={`text-[10px] font-bold uppercase ${theme.textMuted}`}>Sheets / Worker-Day</div>
          <div className={`text-base font-black font-mono ${theme.textMain}`}>{manpower.avgSheetsPerWorkerDay ?? '—'}</div>
          <div className={`text-[10px] ${theme.textMuted}`}>30d benchmark: {manpower.benchmarkSheetsPerWorkerDay ?? '—'}</div>
        </div>
        <div className={`${theme.cardBg} rounded-xl p-2.5`}>
          <div className={`text-[10px] font-bold uppercase ${theme.textMuted}`}>Avg Wage / Sheet</div>
          <div className={`text-base font-black font-mono ${theme.textMain}`}>{manpower.avgWagePerSheet !== null ? fmtINR(manpower.avgWagePerSheet) : '—'}</div>
          <div className={`text-[10px] ${theme.textMuted}`}>{manpower.totalProdSheets30d} accepted units (30d)</div>
        </div>
        <div className={`rounded-xl p-2.5 border ${manpower.lowOutputFlag ? 'border-rose-400 bg-rose-50 text-rose-950' : `${theme.cardBg}`}`}>
          <div className="text-[10px] font-bold uppercase">Shift Output Flag</div>
          <div className="text-xs font-black mt-0.5">
            {manpower.lowOutputFlag ? `−${manpower.lowOutputFlag.pctDrop}% (${fmtINR(manpower.lowOutputFlag.estimatedWageLoss)} loss)` : manpower.productivityCoverage.incomplete ? 'Incomplete data' : 'On track'}
          </div>
          <div className="text-[10px]">
            {manpower.lowOutputFlag ? `${manpower.lowOutputFlag.date}: ${manpower.lowOutputFlag.actualSheets} sh` : manpower.productivityCoverage.incomplete ? 'Match output and attendance' : 'No low-output flag'}
          </div>
        </div>
        <div
          className={`rounded-xl p-2.5 border ${manpower.demandGap.status === 'SHORT_STAFF' ? 'border-amber-400 bg-amber-50 text-amber-950' : `${theme.cardBg}`}`}
        >
          <div className="text-[10px] font-bold uppercase">7d Demand vs Staff</div>
          <div className="text-xs font-black mt-0.5">
            {manpower.demandGap.status === 'SHORT_STAFF'
              ? `Short ${manpower.demandGap.gap7d} sh (+${manpower.demandGap.extraWorkerDaysNeeded} wd)`
              : manpower.demandGap.status === 'IDLE'
                ? 'Headroom available'
                : `Demand ${manpower.demandGap.totalDemand} sh`}
          </div>
          <div className="text-[10px]">Cap: {manpower.demandGap.weeklyCapacity ?? '—'}/wk</div>
        </div>
      </div>

      {manpower.productivityCoverage.incomplete && (
        <p role="status" className="rounded-xl bg-amber-50 border border-amber-300 p-2 text-[11px] text-amber-950">
          Incomplete productivity data: {manpower.matchedProdSheets30d} of {manpower.totalProdSheets30d} accepted units match attendance by date.
          {manpower.productivityCoverage.unmatchedOutputDays > 0 && ` ${manpower.productivityCoverage.unmatchedOutputDays} output day(s) have no matching attendance.`}
          {manpower.productivityCoverage.unmatchedAttendanceDays > 0 && ` ${manpower.productivityCoverage.unmatchedAttendanceDays} attendance day(s) have no recorded output.`}
          {manpower.productivityCoverage.approvedJobs > 0 && ` Recorded linked work: ${manpower.productivityCoverage.recordedJobHours}h across ${manpower.productivityCoverage.jobsWithRecordedHours} of ${manpower.productivityCoverage.approvedJobs} approved jobs.`}
          {' '}Match the job work hours before assessing those shifts; 30-day total production includes all accepted output.
        </p>
      )}

      {/* Consolidated Compact Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {[
            { id: 'ALL', label: `All (${data.employees.length})` },
            { id: 'DAILY', label: `Daily (${data.employees.filter((e) => e.payType === 'DAILY').length})` },
            { id: 'MONTHLY', label: `Monthly (${data.employees.filter((e) => e.payType === 'MONTHLY').length})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setPayFilter(f.id)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                payFilter === f.id ? 'bg-cyan-600 text-white' : `${theme.cardBg} ${theme.textSoft}`
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {subTab === 'haziri' && (
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 text-xs">
              <Calendar className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
              <input
                aria-label="Attendance date"
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className={`px-2 py-1 rounded-lg font-mono text-[11px] ${theme.inputBg}`}
              />
            </div>
            <button
              type="button"
              onClick={handleMarkAllPresent}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Mark unmarked present
            </button>
          </div>
        )}

        {subTab === 'payroll' && (
          <div className="flex flex-wrap min-w-0 items-center gap-2 text-xs">
            <label>
              Week ending <input type="date" max={todayISO()} value={attDate} onChange={(e) => setAttDate(e.target.value || todayISO())} />
            </label>
            <span>Salary month</span>
            <input
              aria-label="Salary month"
              type="month"
              value={payMonth}
              onChange={(e) => setPayMonth(e.target.value || currentMonthISO())}
              className={`px-2 py-1 rounded-lg font-mono text-[11px] ${theme.inputBg}`}
            />
          </div>
        )}
      </div>

      {/* TAB 1: DAILY HAZIRI */}
      {subTab === 'haziri' && (
        <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className={theme.tableHead}>
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Worker / Staff</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Type &amp; Rate</th>
                  <th className="px-3 py-2.5 text-center whitespace-nowrap">Haziri ({attDate})</th>
                  <th className="px-3 py-2.5 text-center whitespace-nowrap">OT Hrs</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Kharchi Due</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${theme.divideCls}`}>
                {employees.map((emp) => {
                  const rec = data.attendance?.[`${emp.id}__${attDate}`] || { status: '', otHours: 0 };
                  return (
                    <tr key={emp.id} className={theme.tableRowHover}>
                      <td className="px-3 py-2.5">
                        <div className={`font-extrabold ${theme.textMain}`}>
                          {emp.name}{' '}
                          <small>
                            {data.contractors.find((c) => c.id === emp.sourceId)?.name || 'Company'} {emp.inContract ? '· included' : ''}
                          </small>
                        </div>
                        <div className={`text-[10px] ${theme.textMuted}`}>
                          {emp.role} • {emp.department}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9px] font-black ${
                            emp.payType === 'DAILY' ? 'bg-amber-100 text-amber-900' : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {emp.payType}
                        </span>
                        <span className={`ml-1.5 font-mono text-[11px] font-bold ${theme.textSoft}`}>{fmtINR(emp.basePay)}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <div className="inline-flex gap-1">
                          {[
                            { code: 'P', label: 'P', active: 'bg-emerald-600 text-white shadow' },
                            { code: 'HD', label: 'Half', active: 'bg-amber-500 text-zinc-950 shadow' },
                            { code: 'A', label: 'A', active: 'bg-rose-600 text-white shadow' },
                          ].map((btn) => (
                            <button
                              key={btn.code}
                              type="button"
                              onClick={() =>
                                attempt(() =>
                                  factoryStore.setAttendance({
                                    empId: emp.id,
                                    date: attDate,
                                    status: btn.code,
                                    otHours: ['A', 'L'].includes(btn.code) ? 0 : rec.otHours,
                                  })
                                )
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                                rec.status === btn.code ? btn.active : `${theme.subtleBg} ${theme.textSoft}`
                              }`}
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <input
                          aria-label={emp.name + ' overtime hours'}
                          type="number"
                          min="0"
                          max="12"
                          step="0.5"
                          value={rec.otHours || 0}
                          onChange={(e) =>
                            attempt(() => {
                              if (Number(e.target.value) > 12) throw Error('Review overtime above 12 hours before recording; a day cannot contain over 24 hours of work.');
                              factoryStore.setAttendance({ empId: emp.id, date: attDate, status: rec.status || 'P', otHours: e.target.value });
                            })
                          }
                          className={`w-14 px-2 py-1 rounded-lg text-center font-mono font-bold ${theme.inputBg}`}
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-black text-rose-600 whitespace-nowrap">{fmtINR(emp.advanceBalance)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: KHARCHI ADVANCE */}
      {subTab === 'advance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form onSubmit={handleGiveAdvance} className={`lg:col-span-4 ${theme.cardBg} rounded-2xl p-4 space-y-2.5 border-t-4 border-t-rose-500 text-xs`}>
            <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
              <HandCoins className="w-4 h-4 text-rose-500" /> Record Kharchi Advance
            </h3>
            <select
              aria-label="Worker"
              value={advForm.empId}
              onChange={(e) => setAdvForm({ ...advForm, empId: e.target.value })}
              className={`w-full px-2.5 py-2 rounded-xl font-bold ${theme.inputBg}`}
            >
              {data.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} (Due: {fmtINR(e.advanceBalance)})
                </option>
              ))}
            </select>
            <label>
              Worker supplied by
              <select
                className={'w-full p-2 rounded-lg ' + theme.inputBg}
                value={newEmp.sourceId || ''}
                onChange={(e) => setNewEmp({ ...newEmp, sourceId: e.target.value, inContract: !!e.target.value })}
              >
                <option value="">Company</option>
                {data.contractors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {newEmp.sourceId && (
              <label className="block">
                <input type="checkbox" checked={!!newEmp.inContract} onChange={(e) => setNewEmp({ ...newEmp, inContract: e.target.checked })} /> Wages included
                in contract · block separate payroll
              </label>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Amount ₹"
                type="number"
                min="1"
                placeholder="Amount ₹"
                value={advForm.amount}
                onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })}
                className={`px-2.5 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
                required
              />
              <select
                aria-label="Advance payment method"
                value={advForm.mode}
                onChange={(e) => setAdvForm({ ...advForm, mode: e.target.value })}
                className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
              >
                <option>Cash</option>
                <option>UPI</option>
                <option>Bank</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Date"
                type="date"
                value={advForm.date}
                onChange={(e) => setAdvForm({ ...advForm, date: e.target.value })}
                className={`px-2.5 py-1.5 rounded-xl ${theme.inputBg}`}
              />
              <input
                aria-label="Note"
                type="text"
                placeholder="Note"
                value={advForm.note}
                onChange={(e) => setAdvForm({ ...advForm, note: e.target.value })}
                className={`px-2.5 py-1.5 rounded-xl ${theme.inputBg}`}
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black uppercase cursor-pointer">
              Give Kharchi
            </button>
          </form>

          <div className={`lg:col-span-8 ${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="px-4 py-2.5 border-b border-stone-200/70 flex justify-between items-center text-xs">
              <h3 className={`font-black ${theme.textMain}`}>Advance Ledger</h3>
              <span className="font-mono font-black text-rose-600">Pending: {fmtINR(totalPendingAdv)}</span>
            </div>
            <div className={`divide-y ${theme.divideCls}`}>
              {data.advances.map((adv) => (
                <div key={adv.id} className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${theme.tableRowHover}`}>
                  <div className="min-w-0">
                    <div className={`font-extrabold truncate ${theme.textMain}`}>{adv.empName}</div>
                    <div className={`text-[10px] truncate ${theme.textMuted}`}>
                      {adv.date} • {adv.mode} • {adv.note}
                    </div>
                  </div>
                  <span className="font-mono font-black text-rose-600 bg-rose-100 px-2 py-0.5 rounded-lg shrink-0 whitespace-nowrap">
                    +{fmtINR(adv.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SALARY SETTLEMENT */}
      {subTab === 'payroll' && (
        <div className="space-y-4">
          <p className="text-xs">
            Paid attendance corrections leave the original slip unchanged. A separate status shows whether a worker is owed money or a recovery is pending.
          </p>
          <p className="text-xs">
            Only unpaid attendance is included. Daily wages use the 7 days ending on the date above. Monthly staff use the selected month. Check older slips
            without linked days before making any correction.
          </p>{' '}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {employees.map((emp) => {
              const marked = getMonthAttendanceSummary(emp);
              const hasSlip = (data.salaryPayouts || []).some((p) => p.empId === emp.id);
              const settledLabel = !marked.days && hasSlip ? 'Already paid' : 'No unpaid days';
              return (
                <div
                  key={emp.id}
                  className={`${theme.cardBg} rounded-2xl p-3.5 flex items-center justify-between gap-3 border-l-4 ${emp.payType === 'DAILY' ? 'border-l-amber-500' : 'border-l-indigo-600'}`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-black text-sm truncate ${theme.textMain}`}>{emp.name}</span>
                      <span
                        className={`text-[9px] font-black px-2 py-0.5 rounded-full shrink-0 ${emp.payType === 'DAILY' ? 'bg-amber-100 text-amber-900' : 'bg-indigo-100 text-indigo-800'}`}
                      >
                        {emp.payType}
                      </span>
                      {!marked.days && hasSlip && (
                        <span className="text-[9px] font-black px-2 py-0.5 rounded-full shrink-0 bg-emerald-100 text-emerald-800">
                          Paid
                        </span>
                      )}
                    </div>
                    <div className={`text-[10px] truncate ${theme.textMuted}`}>
                      {emp.role} • {marked.days ? `${marked.days}d / ${marked.otHours}h OT` : settledLabel}
                    </div>
                    <div className="flex gap-3 text-[11px] font-mono">
                      <span className={theme.textSoft}>
                        Base: <strong>{fmtINR(emp.basePay)}</strong>
                      </span>
                      <span className="text-rose-600 font-bold">Adv: {fmtINR(emp.advanceBalance)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={activeRole !== 'OWNER' || emp.inContract || !marked.days}
                    title={activeRole !== 'OWNER' ? 'Owner approval required' : emp.inContract ? 'Included in contractor payment' : marked.days ? 'Pay unpaid days' : settledLabel}
                    onClick={() => openSettleModal(emp)}
                    className={`px-3 py-2 rounded-xl text-[11px] font-black flex items-center gap-1 shrink-0 whitespace-nowrap ${
                      activeRole !== 'OWNER' || emp.inContract || !marked.days
                        ? 'bg-stone-200 text-stone-600 cursor-not-allowed'
                        : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                    }`}
                  >
                    <Wallet className="w-3.5 h-3.5" /> {activeRole !== 'OWNER' ? 'Owner only' : !marked.days && hasSlip ? 'Paid' : 'Settle'}
                  </button>
                </div>
              );
            })}
          </div>
          <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="px-4 py-2.5 border-b border-stone-200/70">
              <h3 className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>Settled Salary Slips</h3>
            </div>
            <div className={`divide-y ${theme.divideCls}`}>
              {data.salaryPayouts.map((p) => (

                <div key={p.id} className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${theme.tableRowHover}`}>
                  <div className="min-w-0">
                    <div className={`font-extrabold truncate ${theme.textMain}`}>
                      {p.empName} <span className={`font-normal ${theme.textMuted}`}>({p.periodLabel})</span>
                    </div>
                    <div className={`text-[10px] truncate ${theme.textMuted}`}>
                      Gross {fmtINR(p.grossEarned)} • Deducted -{fmtINR(p.advanceDeducted)}
                    </div>
                    {p.shifts?.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer">Paid days and corrections</summary>
                        {(p.corrections || []).map((c) => {
                          const state = correctionState(c);
                          return (
                            <div key={c.id} className="break-words my-2 border rounded-lg p-2 space-y-1">
                              <p>
                                {c.date} · {c.before.status} to {c.after.status} · {c.reason} · difference {fmtINR(state.difference)}{' '}
                                <strong className={state.pending ? 'text-amber-700' : 'text-emerald-700'}>{state.label}</strong>
                                {c.settlement && ` · ${c.settlement.date} ${c.settlement.mode || 'noncash'} · Ref ${c.settlement.reference}`}
                              </p>
                              {state.pending && activeRole === 'OWNER' && (
                                <form className="grid gap-1.5" onSubmit={(event) => {
                                  event.preventDefault();
                                  const f = event.currentTarget;
                                  attempt(() => {
                                    factoryStore.settlePayrollCorrection({ payoutId: p.id, correctionId: c.id, ...Object.fromEntries(new FormData(f)) });
                                    f.reset();
                                    showToast('Correction settlement recorded.');
                                  });
                                }}>
                                  <select name="kind" required aria-label="Actual correction settlement type" className={theme.inputBg}>
                                    <option value="">Choose actual settlement</option>
                                    <option value={state.difference > 0 ? 'PAID' : 'RECOVERED'}>{state.difference > 0 ? 'Paid to worker' : 'Recovered from worker'}</option>
                                    <option value="ADJUSTED">Adjusted without cash movement</option>
                                  </select>
                                  <select name="mode" aria-label="Actual settlement payment mode" className={theme.inputBg}>
                                    <option value="">No payment mode (only noncash)</option>
                                    {['Cash','Bank','UPI','Cheque'].map((mode) => <option key={mode}>{mode}</option>)}
                                  </select>
                                  <input required name="reference" aria-label="Settlement reference" className={theme.inputBg} placeholder="Transaction / adjustment reference" />
                                  <small>Record only an actual settlement. This does not initiate a payment.</small>
                                  <button type="submit" className="font-bold border rounded-lg p-1">Record settlement</button>
                                </form>
                              )}
                              {state.pending && activeRole !== 'OWNER' && <small>Owner must record the actual settlement.</small>}
                            </div>
                          );
                        })}
                        {activeRole === 'OWNER' && (
                        <form
                          className="grid gap-2 py-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const f = e.currentTarget;
                            attempt(() => {
                              factoryStore.correctPaidShift({ payoutId: p.id, ...Object.fromEntries(new FormData(f)) });
                              f.reset();
                              showToast('Attendance correction recorded. Review the difference before settling separately.');
                            });
                          }}
                        >
                          <select aria-label="Paid date" className={theme.inputBg} name="date" required>
                            <option value="">Paid shift</option>
                            {p.shifts.map((a) => (
                              <option key={a.date} value={a.date}>
                                {a.date} · {a.status} · {a.otHours}h OT
                              </option>
                            ))}
                          </select>
                          <select aria-label="Corrected attendance" className={theme.inputBg} name="status" required>
                            <option value="">Corrected attendance</option>
                            <option value="P">Present</option>
                            <option value="HD">Half-day</option>
                            <option value="L">Leave</option>
                            <option value="A">Absent</option>
                          </select>
                          <input
                            type="number"
                            min="0"
                            max="12"
                            step="0.5"
                            aria-label="Corrected overtime"
                            name="otHours"
                            className={theme.inputBg}
                            required
                            placeholder="Corrected OT hours"
                          />
                          <input required name="reason" aria-label="Correction reason" className={theme.inputBg} placeholder="Correction reason" />
                          <small>The original amount stays paid. Keep overtime and assigned work within the same 24-hour day. Any difference is tracked separately; a correction does not itself pay or collect money.</small>
                          <button className="font-bold border rounded-lg p-1">Record correction</button>
                        </form>
                        )}
                      </details>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                    <strong className="font-mono text-emerald-600">{fmtINR(p.netPaid)}</strong>
                    <button
                      type="button"
                      onClick={() => onPreviewPayslip(p)}
                      className="px-2 py-1 rounded-lg bg-cyan-100 text-cyan-800 hover:bg-cyan-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" /> Slip
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Settle Payroll Modal */}
      {settleModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleConfirmSettlement} className={`${theme.cardBg} w-full max-w-md rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Settle Pay — {settleModal.name}</h3>
            <p className="text-sm font-bold">{settleForm.periodLabel}</p>
            <p className="text-xs max-h-24 overflow-auto">{settleForm.shifts.map((s) => s.date + ' ' + s.status).join(' · ')}</p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Days</label>
                <input
                  type="number"
                  step="0.5"
                  value={settleForm.daysWorked}
                  readOnly
                  aria-label="Unpaid days"

                  className={`w-full px-3 py-1.5 rounded-xl font-mono ${theme.inputBg}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>OT Hrs</label>
                <input
                  type="number"
                  step="0.5"
                  value={settleForm.otHours}
                  readOnly
                  aria-label="Unpaid overtime"

                  className={`w-full px-3 py-1.5 rounded-xl font-mono ${theme.inputBg}`}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Gross ₹</label>
                <input readOnly aria-label="Verified gross" value={settleForm.grossEarned} className="w-full bg-transparent" />
              </div>
              <div>
                <label className="block text-[10px] font-bold mb-1 text-rose-600">Deduct Adv (Max {fmtINR(settleModal.advanceBalance)})</label>
                <input
                  aria-label="Advance Deducted"
                  type="number"
                  min="0"
                  max={settleModal.advanceBalance}
                  value={settleForm.advanceDeducted}
                  onChange={(e) => setSettleForm({ ...settleForm, advanceDeducted: e.target.value })}
                  className={`w-full px-3 py-1.5 rounded-xl font-mono font-bold ${theme.inputBg}`}
                />
              </div>
            </div>
            <div className="rounded-xl bg-emerald-600 text-white p-3 flex justify-between items-center font-black">
              <span>Net Payable</span>
              <span className="font-mono text-base">{fmtINR(Math.max(0, Number(settleForm.grossEarned || 0) - Number(settleForm.advanceDeducted || 0)))}</span>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setSettleModal(null)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">
                Pay &amp; Print
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Employee Modal */}
      {showAddEmp && (
        <EntryDialog
          id="emp-title"
          theme={theme}
          title="Add Factory Worker / Staff"
          closeLabel="Close add staff"
          onClose={() => setShowAddEmp(false)}
          onSubmit={handleAddWorker}
          error={entryError}
        >
          <label>
            Full name
            <input
              type="text"
              placeholder="Full Name"
              value={newEmp.name}
              onChange={(e) => setNewEmp({ ...newEmp, name: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              Role
              <input
                type="text"
                placeholder="Role"
                value={newEmp.role}
                onChange={(e) => setNewEmp({ ...newEmp, role: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
              />
            </label>
            <label>
              Department
              <select
                value={newEmp.department}
                onChange={(e) => setNewEmp({ ...newEmp, department: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
              >
                <option>Pressing</option>
                <option>Peeling</option>
                <option>Finishing</option>
                <option>Boiler</option>
                <option>Dispatch</option>
                <option>Office</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label>
              Pay type
              <select
                value={newEmp.payType}
                onChange={(e) => setNewEmp({ ...newEmp, payType: e.target.value, basePay: e.target.value === 'MONTHLY' ? '18000' : '600' })}
                className={`px-2 py-2 rounded-xl font-bold ${theme.inputBg}`}
              >
                <option value="DAILY">Daily</option>
                <option value="MONTHLY">Monthly</option>
              </select>
            </label>
            <label>
              {newEmp.payType === 'DAILY' ? 'Daily pay ₹' : 'Monthly pay ₹'}
              <input
                type="number"
                placeholder="Base ₹"
                value={newEmp.basePay}
                onChange={(e) => setNewEmp({ ...newEmp, basePay: e.target.value })}
                className={`px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
                required
              />
            </label>
            <label>
              Overtime ₹/hr
              <input
                type="number"
                placeholder="OT/Hr ₹"
                value={newEmp.otRatePerHr}
                onChange={(e) => setNewEmp({ ...newEmp, otRatePerHr: e.target.value })}
                className={`px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
              />
            </label>
          </div>
        </EntryDialog>
      )}
    </div>
  );
}
