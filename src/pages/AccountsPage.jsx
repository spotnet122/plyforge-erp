import { invoiceBeforeTax, salesBreakdown, payrollCorrectionPayments } from '../utils/finance.js';
import { backupName, backupSize } from '../utils/recordMessages.js';
import { stockRegister } from '../utils/registers.js';
import { missingInvoiceIssuerFields } from '../utils/invoicePrint.js';
import { AppModal, DataCard, DataTable, Field, KpiRow, PageHeader, TabBar, StatusBadge, themeOf } from '../components/ErpUI.jsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Palette, Settings, Download, Upload, RotateCcw, Trash2, Plus, Coins, FileSpreadsheet, ShieldCheck, Layers } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { apiClient } from '../services/apiClient';
import { ERP_THEMES, THEME_ORDER } from '../utils/themes';
import { exportRowsToCSV, fmtINR, todayISO } from '../utils/plywoodMath';

function gstRegister(data) {
  const bills = data.bills.filter((b) => b.status !== 'VOID' && b.billType === 'GST');
  const byNumber = new Map(bills.map((b) => [b.billNumber, b]));
  const notes = data.creditNotes
    .filter((c) => byNumber.has(c.origBillNumber))
    .map((c) => ({
      ...c,
      partyGstin: byNumber.get(c.origBillNumber).partyGstin,
      subTaxable: -c.subTaxable,
      cgst: -c.cgst,
      sgst: -c.sgst,
      igst: -c.igst,
      grandTotal: -c.grandTotal,
    }));
  return [...bills.map((b) => ({ ...b, subTaxable: invoiceBeforeTax(b) })), ...notes];
}
export default function AccountsPage({ chooseTheme, activeThemeKey, data, theme, activeRole = 'OWNER', showToast, controlledSubTab, onSubTabChange, onOpenUserAdmin, onLogout, controlledMonth, onMonthChange, controlledSettingsTab, onSettingsTabChange }) {
  const [internalSubTab, setInternalSubTab] = useState('accounts'); // 'accounts' | 'ca' | 'themes'
  const subTab = controlledSubTab || internalSubTab;
  const setSubTab = onSubTabChange || setInternalSubTab;
  const [localSettingsTab, setLocalSettingsTab] = useState('access');
  const settingsTab = controlledSettingsTab || localSettingsTab;
  const setSettingsTab = onSettingsTabChange || setLocalSettingsTab; // 'access' | 'profile' | 'themes' | 'backups'
  const [showExpModal, setShowExpModal] = useState(false);
  const [voidExp, setVoidExp] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const [expSearch, setExpSearch] = useState('');
  const fileRef = useRef(null);
  const [cloudBackups, setCloudBackups] = useState([]);
  const [backupBusy, setBackupBusy] = useState(false);

  const [more, setMore] = useState(false);
  const loadCloudBackups = async (append = false) => {
    if (activeRole !== 'OWNER') return;
    try {
      const res = await apiClient.listBackups(append ? cloudBackups.length : 0);
      setCloudBackups((previous) => [...new Map([...(append ? previous : []), ...res.backups].map((b) => [b.id, b])).values()]);
      setMore(Boolean(res.hasMore));
    } catch (error) {
      showToast(error.message, true);
    }
  };

  useEffect(() => {
    if (subTab === 'themes' && activeRole === 'OWNER') loadCloudBackups();
  }, [subTab, activeRole]);

  const [expForm, setExpForm] = useState({
    date: todayISO(),
    category: 'Electricity / DG Diesel',
    title: '',
    amount: '',
    mode: 'Cash',
  });

  const [settingsDraft, setSettingsDraft] = useState(data.settings);

  useEffect(() => {
    setSettingsDraft(data.settings);
  }, [data.settings]);

  const pnl = useMemo(() => {
    const sales = salesBreakdown(data.bills, data.creditNotes);
    const gstOut = gstRegister(data).reduce((a, b) => a + Number(b.cgst || 0) + Number(b.sgst || 0) + Number(b.igst || 0), 0);
    const expTotal = data.expenses.filter((item) => item.status !== 'VOID').reduce((a, e) => a + Number(e.amount || 0), 0);
    const corrections = payrollCorrectionPayments(data.salaryPayouts);
    const payrollCorrectionsPaid = corrections.filter(r => r.kind === 'PAID').reduce((a, r) => a + r.amount, 0);
    const payrollRecovered = corrections.filter(r => r.kind === 'RECOVERED').reduce((a, r) => a + r.amount, 0);
    const payrollPaid = (data.salaryPayouts || []).reduce((a, p) => a + Number(p.netPaid || 0), 0) + payrollCorrectionsPaid - payrollRecovered;
    return { sales, gstOut, expTotal, payrollPaid, payrollCorrectionsPaid, payrollRecovered };
  }, [data]);

  const [internalMonth, setInternalMonth] = useState(todayISO().slice(0, 7));
  const month = controlledMonth || internalMonth;
  const setMonth = onMonthChange || setInternalMonth;
  const within = (b) => b.date?.slice(0, 7) === month;
  const caReports = useMemo(() => {
    const gstBills = gstRegister(data).filter(within);
    const b2b = gstBills.filter((b) => Boolean(b.partyGstin && b.partyGstin.trim().length === 15));
    const b2c = gstBills.filter((b) => !(b.partyGstin && b.partyGstin.trim().length === 15));

    const sumTax = (arr) => ({
      invoices: arr.filter((row) => !row.origBillNumber).length,
      creditNotes: arr.filter((row) => row.origBillNumber).length,
      taxable: arr.reduce((a, b) => a + Number(b.subTaxable || 0), 0),
      cgst: arr.reduce((a, b) => a + Number(b.cgst || 0), 0),
      sgst: arr.reduce((a, b) => a + Number(b.sgst || 0), 0),
      igst: arr.reduce((a, b) => a + Number(b.igst || 0), 0),
      total: arr.reduce((a, b) => a + Number(b.grandTotal || 0), 0),
    });

    const stockMovement = stockRegister(data, month + '-01', month + '-31');

    return {
      b2b: sumTax(b2b),
      b2c: sumTax(b2c),
      allGst: sumTax(gstBills),
      stockMovement,
    };
  }, [data, month]);

  const handleAddExpense = (e) => {
    e.preventDefault();
    if (!expForm.title.trim() || Number(expForm.amount) <= 0) return;
    try {
      factoryStore.addExpense(expForm);
      showToast(`Expense recorded: ${fmtINR(expForm.amount)}`);
      setExpForm({ ...expForm, title: '', amount: '' });
      setShowExpModal(false);
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleSaveSettings = (e) => {
    e.preventDefault();
    const profile = {
      ...settingsDraft,
      factoryName: String(settingsDraft.factoryName || '').trim(),
      address: String(settingsDraft.address || '').trim(),
      stateCode: String(settingsDraft.stateCode || '').trim(),
      gstin: String(settingsDraft.gstin || '').trim().toUpperCase(),
    };
    const missing = missingInvoiceIssuerFields(profile, Boolean(profile.gstin));
    if (missing.length) {
      showToast(`Complete the factory profile: ${missing.join(', ')}.`, true);
      return;
    }
    try {
      factoryStore.updateSettings(profile);
      showToast('Factory Profile & Invoice Footer saved.');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleExportJSON = async () => {
    try {
      const snapshot = await apiClient.exportFactory();
      const blob = new Blob([JSON.stringify(snapshot.state, null, 2)], { type: 'application/json' });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ssm-infratech-backup-${todayISO()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      showToast('Backup download started. Check the file in Downloads.');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleImportJSON = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        factoryStore.importBackupJSON(reader.result);
        showToast('Factory records restored from backup.');
      } catch (err) {
        showToast(err.message, true);
      }
    };
    reader.onerror = () => showToast('Could not open this file. Choose another backup.', true);
    reader.readAsText(file);
  };

  return (
    <div className="space-y-4 animate-enter">
      {/* Compact Header (hidden when parent renders unified Hisab & Staff tabs) */}
      {!controlledSubTab && (
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
            <Coins className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-black truncate ${theme.textMain}`}>Expenses &amp; Settings</h2>
            <p className={`text-[11px] truncate ${theme.textMuted}`}>Daily expenses, CA export, and factory settings</p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-amber-950/10 border border-amber-500/20 overflow-x-auto scrollbar-none shrink-0">
          {[
            { id: 'accounts', label: 'Expenses' },
            { id: 'ca', label: 'CA Export' },
            ...(activeRole === 'OWNER' ? [{ id: 'themes', label: 'Settings' }] : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === t.id ? 'bg-amber-500 text-zinc-950 shadow' : `${theme.textSoft}`
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* TAB 1: EXPENSES */}
      {subTab === 'accounts' && (
        <div className="space-y-4">
          <KpiRow
            theme={theme}
            cols={`grid-cols-2 ${activeRole === 'OWNER' ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}
            items={[
              ...(activeRole === 'OWNER'
                ? [{ label: 'Sales Before Tax', value: fmtINR(pnl.sales.total), hint: `Goods ${fmtINR(pnl.sales.goods)} · Chg ${fmtINR(pnl.sales.charges)}`, tone: 'emerald' }]
                : []),
              { label: 'GST Output Tax', value: fmtINR(pnl.gstOut), hint: 'Net of credit notes', tone: 'indigo' },
              { label: 'Factory Expenses', value: fmtINR(pnl.expTotal), hint: `${data.expenses.filter((e) => e.status !== 'VOID').length} active entries`, tone: 'amber' },
              { label: 'Net Payroll Paid', value: fmtINR(pnl.payrollPaid), hint: `Corr ${fmtINR(pnl.payrollCorrectionsPaid)} · Rec ${fmtINR(pnl.payrollRecovered)}`, tone: 'sky' },
            ]}
          />

          <DataCard
            theme={theme}
            title="Factory Expense Book"
            subtitle="All daily expenses grouped in one clean searchable table."
            search={expSearch}
            onSearch={setExpSearch}
            searchPlaceholder="Search category, title, date..."
            toolbar={
              <button
                type="button"
                onClick={() => setShowExpModal(true)}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" /> Log Expense
              </button>
            }
          >
            <DataTable
              theme={theme}
              minWidth="min-w-[640px]"
              emptyText="No expenses logged yet. Click Log Expense."
              headers={[
                { label: 'Date' },
                { label: 'Category' },
                { label: 'Particulars' },
                { label: 'Mode' },
                { label: 'Amount', align: 'right' },
                { label: 'Action', align: 'right' },
              ]}
              rows={data.expenses
                .filter((exp) => exp.status !== 'VOID')
                .filter((exp) => !expSearch.trim() || [exp.category, exp.title, exp.date, exp.mode].join(' ').toLowerCase().includes(expSearch.trim().toLowerCase()))
                .map((exp) => (
                  <tr key={exp.id} className={theme.tableRowHover}>
                    <td className={`px-3.5 py-2.5 whitespace-nowrap ${theme.textMuted}`}>{exp.date}</td>
                    <td className="px-3.5 py-2.5"><StatusBadge tone="amber">{exp.category}</StatusBadge></td>
                    <td className="px-3.5 py-2.5 font-bold">{exp.title}</td>
                    <td className="px-3.5 py-2.5">{exp.mode}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-black text-rose-600 tabular-nums">{fmtINR(exp.amount)}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setVoidExp(exp);
                          setVoidReason('');
                        }}
                        className="px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        title="Void expense"
                      >
                        <Trash2 className="w-3 h-3" /> Void
                      </button>
                    </td>
                  </tr>
                ))}
            />
          </DataCard>

          <AppModal
            open={showExpModal}
            title="Log Factory Expense"
            theme={theme}
            maxWidth="max-w-md"
            onClose={() => setShowExpModal(false)}
            onSubmit={handleAddExpense}
            footer={
              <>
                <button type="button" onClick={() => setShowExpModal(false)} className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${theme.subtleBg}`}>Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-black cursor-pointer">Save Expense</button>
              </>
            }
          >
            <Field label="Expense Category">
              <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className={`w-full px-3 py-2 rounded-xl text-xs ${theme.inputBg}`}>
                <option>Electricity / DG Diesel</option>
                <option>Machine Maintenance</option>
                <option>Labour Tea &amp; Welfare</option>
                <option>Boiler Fuel / Wood</option>
                <option>Freight / Transport</option>
                <option>Office / Misc</option>
              </select>
            </Field>
            <Field label="Particulars">
              <input required type="text" placeholder="What was paid?" value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} className={`w-full px-3 py-2 rounded-xl text-xs ${theme.inputBg}`} />
            </Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Amount ₹">
                <input required type="number" min="1" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className={`w-full px-2.5 py-2 rounded-xl text-xs font-mono font-bold ${theme.inputBg}`} />
              </Field>
              <Field label="Mode">
                <select value={expForm.mode} onChange={(e) => setExpForm({ ...expForm, mode: e.target.value })} className={`w-full px-2.5 py-2 rounded-xl text-xs ${theme.inputBg}`}>
                  <option>Cash</option>
                  <option>UPI</option>
                  <option>Bank</option>
                </select>
              </Field>
              <Field label="Date">
                <input required type="date" value={expForm.date} onChange={(e) => setExpForm({ ...expForm, date: e.target.value })} className={`w-full px-2 py-2 rounded-xl text-xs ${theme.inputBg}`} />
              </Field>
            </div>
          </AppModal>

          <AppModal
            open={Boolean(voidExp)}
            title="Void Expense"
            subtitle={voidExp ? `${voidExp.title} · ${fmtINR(voidExp.amount)}` : ''}
            theme={theme}
            maxWidth="max-w-sm"
            onClose={() => setVoidExp(null)}
            onSubmit={(e) => {
              e.preventDefault();
              try {
                factoryStore.deleteExpense(voidExp.id, voidReason);
                setVoidExp(null);
                showToast('Expense voided with a reason.');
              } catch (err) {
                showToast(err.message, true);
              }
            }}
            footer={
              <>
                <button type="button" onClick={() => setVoidExp(null)} className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${theme.subtleBg}`}>Cancel</button>
                <button type="submit" className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer">Confirm Void</button>
              </>
            }
          >
            <Field label="Reason (required)">
              <input required type="text" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} className={`w-full px-3 py-2 rounded-xl text-xs ${theme.inputBg}`} />
            </Field>
          </AppModal>
        </div>
      )}

      {/* TAB 2: CA-READY GSTR-1 & MONTHLY STOCK REGISTER */}
      {subTab === 'ca' && (
        <div className="space-y-4">
          {!controlledMonth && (
            <label className="flex items-center justify-end gap-3 text-xs font-bold">
              GST &amp; stock month{' '}
              <input
                aria-label="Register month"
                className={`${theme.inputBg} px-2.5 py-1.5 rounded-xl`}
                type="month"
                max={todayISO().slice(0, 7)}
                value={month}
                onChange={(e) => setMonth(e.target.value || todayISO().slice(0, 7))}
              />
            </label>
          )}
          <div className={`${theme.cardBg} rounded-2xl p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-xs sm:text-sm font-black flex items-center gap-1.5 ${theme.textMain}`}>
                <ShieldCheck className="w-4 h-4 text-indigo-600" /> GST sales less credit notes · review before filing (HSN {data.settings.hsnCode})
              </h3>
              <button
                type="button"
                onClick={() => {
                  exportRowsToCSV(
                    'gst-sales-' + month + '.csv',
                    ['Document', 'Original invoice', 'Invoice No', 'Date', 'Party', 'Buyer GSTIN', 'Type', 'Taxable', 'CGST', 'SGST', 'IGST', 'Invoice Value'],
                    gstRegister(data)
                      .filter(within)
                      .map((b) => [
                        b.billType,
                        b.origBillNumber || '',
                        b.billNumber,
                        b.date,
                        b.partyName,
                        b.partyGstin || 'B2C',
                        b.partyGstin?.trim().length === 15 ? 'B2B' : 'B2C',
                        b.subTaxable,
                        b.cgst,
                        b.sgst,
                        b.igst,
                        b.grandTotal,
                      ])
                  );
                  showToast('CA GSTR-1 CSV downloaded!');
                }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export GSTR-1 CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-xs">
                <thead className={theme.tableHead}>
                  <tr>
                    <th className="px-3 py-2">Supply Category</th>
                    <th className="px-3 py-2 text-right">Invoices</th>
                    <th className="px-3 py-2 text-right">Credit notes</th>
                    <th className="px-3 py-2 text-right">Taxable ₹</th>
                    <th className="px-3 py-2 text-right">CGST</th>
                    <th className="px-3 py-2 text-right">SGST</th>
                    <th className="px-3 py-2 text-right">IGST</th>
                    <th className="px-3 py-2 text-right">Total Value</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divideCls}`}>
                  {[
                    { label: 'B2B (Registered GSTIN Dealers)', row: caReports.b2b },
                    { label: 'B2C (Unregistered / Local)', row: caReports.b2c },
                  ].map((item) => (
                    <tr key={item.label}>
                      <td className={`px-3 py-2.5 font-bold ${theme.textMain}`}>{item.label}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{item.row.invoices}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{item.row.creditNotes}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{fmtINR(item.row.taxable)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-indigo-600">{fmtINR(item.row.cgst)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-indigo-600">{fmtINR(item.row.sgst)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-indigo-600">{fmtINR(item.row.igst)}</td>
                      <td className={`px-3 py-2.5 text-right font-mono font-black ${theme.textMain}`}>{fmtINR(item.row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={`${theme.cardBg} rounded-2xl p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-xs sm:text-sm font-black flex items-center gap-1.5 ${theme.textMain}`}>
                <Layers className="w-4 h-4 text-blue-600" /> Monthly Sheet Stock Movement · {month}
              </h3>
              <button
                type="button"
                onClick={() => {
                  exportRowsToCSV(
                    'stock-' + month + '.csv',
                    ['SKU', 'Size', 'Opening Sheets', 'Opening basis', 'Adjustments and new stock', 'Produced', 'Billed / out', 'Returns', 'Closing Sheets'],
                    caReports.stockMovement.map((r) => [
                      r.name,
                      r.size,
                      r.opening,
                      r.legacy ? 'Reconstructed' : 'Ledger',
                      r.adjusted,
                      r.produced,
                      r.dispatched,
                      r.returned,
                      r.closing,
                    ])
                  );
                  showToast('Stock movement sheet exported!');
                }}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Stock Sheet
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead className={theme.tableHead}>
                  <tr>
                    <th className="px-3 py-2">Plywood SKU</th>
                    <th className="p-2 text-right">Opening</th>
                    <th className="p-2 text-right">± Adj. / new stock</th>
                    <th className="px-3 py-2 text-right text-emerald-600">+ Produced</th>
                    <th className="px-3 py-2 text-right text-rose-600">- Billed / out</th>
                    <th className="px-3 py-2 text-right text-cyan-600">+ Returns</th>
                    <th className="px-3 py-2 text-right">Closing</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divideCls}`}>
                  {caReports.stockMovement.map((r) => (
                    <tr key={r.id} className={theme.tableRowHover}>
                      <td className={`px-3 py-2 font-bold ${theme.textMain}`}>
                        {r.name} <span className={theme.textMuted}>({r.size})</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">
                        {r.opening} {r.legacy ? '(reconstructed)' : ''}
                      </td>
                      <td className="text-right p-2">{r.adjusted}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-600 font-bold">+{r.produced}</td>
                      <td className="px-3 py-2 text-right font-mono text-rose-600 font-bold">-{r.dispatched}</td>
                      <td className="px-3 py-2 text-right font-mono text-cyan-600">+{r.returned}</td>
                      <td className={`px-3 py-2 text-right font-mono font-black ${theme.textMain}`}>{r.closing} Sh</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: OWNER-ONLY SETTINGS (FULL-WIDTH ALIGNED TABBED GROUPS) */}
      {subTab === 'themes' && activeRole === 'OWNER' && (
        <div className="space-y-4 w-full">
          <PageHeader
            icon={Settings}
            iconCls="bg-slate-200 text-slate-800"
            title="Settings"
            subtitle="Owner-only controls: staff access, GST & company profile, themes, and online backups."
            theme={theme}
            tabs={
              <TabBar
                theme={theme}
                active={settingsTab}
                onChange={setSettingsTab}
                accentCls="bg-slate-900 text-white shadow-sm"
                items={[
                  { id: 'access', label: 'Staff & Access' },
                  { id: 'profile', label: 'Company & GST' },
                  { id: 'themes', label: 'Themes' },
                  { id: 'backups', label: 'Backups & Restore' },
                ]}
              />
            }
          />
          <div className="grid grid-cols-1 gap-4 w-full">
          <div className={settingsTab === 'profile' ? 'hidden' : 'space-y-4 w-full'}>
            <div className={`${settingsTab === 'access' ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch' : 'hidden'} w-full`}>
              <div className={`${theme.cardBg} h-full flex flex-col justify-between rounded-2xl p-5 space-y-3 text-xs border-t-4 border-t-indigo-600`}>
                <div className="space-y-2">
                  <h3 className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>Staff, Operator Access &amp; Logs</h3>
                  <p className={theme.textMuted}>
                    Manage the single Operator account, reset codes, permissions, and review the full factory activity log.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  {onOpenUserAdmin && (
                    <button
                      type="button"
                      onClick={onOpenUserAdmin}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black cursor-pointer"
                    >
                      Open Staff &amp; Access Manager
                    </button>
                  )}
                  {onLogout && (
                    <button
                      type="button"
                      onClick={onLogout}
                      className="px-4 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 font-black cursor-pointer"
                    >
                      Sign Out
                    </button>
                  )}
                </div>
              </div>
              <div className={`${theme.cardBg} h-full flex flex-col justify-between rounded-2xl p-5 space-y-3 text-xs border-t-4 border-t-amber-500`}>
                <div className="space-y-2">
                  <h3 className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>Optional Workflow Preferences</h3>
                  <p className={theme.textMuted}>Keep factory operations focused strictly on what you track daily.</p>
                </div>
                <label className={`flex items-start gap-2.5 p-3 rounded-xl cursor-pointer ${theme.subtleBg} ${theme.textSoft}`}>
                  <input
                    type="checkbox"
                    checked={Boolean(data.settings?.trackContractorInternals)}
                    onChange={(e) => {
                      factoryStore.updateSettings({ trackContractorInternals: e.target.checked });
                      showToast(e.target.checked ? 'Contractor internal tracking enabled.' : 'Contractor internal tracking kept OFF.');
                    }}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className={theme.textMain}>Track contractor internal labour (optional)</strong>
                    <span className="block text-[11px] opacity-80 mt-0.5">Keep OFF unless you want to track contractor&apos;s own workers.</span>
                  </span>
                </label>
              </div>
            </div>
            <div className={`${settingsTab === 'themes' ? '' : 'hidden'} ${theme.cardBg} rounded-2xl p-5 space-y-3 w-full`}>
              <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
                <Palette className="w-4 h-4 text-orange-500" /> Personal theme on this device
              </h3>
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 items-stretch">
                {THEME_ORDER.map((key) => {
                  const t = ERP_THEMES[key];
                  const active = activeThemeKey === t.id;
                  return (
                    <button
                      aria-label={t.name}
                      key={t.id}
                      type="button"
                      onClick={() => chooseTheme(t.id)}
                      className={`p-2.5 rounded-xl text-left border-2 transition cursor-pointer ${
                        active ? 'border-amber-500 ring-2 ring-amber-500/30' : 'border-stone-200/70'
                      } ${theme.subtleBg}`}
                    >
                      <div className="flex items-center gap-1 mb-1.5">
                        {t.swatch.map((hex, i) => (
                          <span key={i} className="w-3.5 h-3.5 rounded-full border border-white/50" style={{ backgroundColor: hex }} />
                        ))}
                      </div>
                      <div className={`font-black text-[11px] truncate ${theme.textMain}`}>{t.name}</div>
                      <div className={`text-[9px] truncate ${theme.textMuted}`}>{t.tagline}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`${settingsTab === 'backups' ? '' : 'hidden'} ${theme.cardBg} rounded-2xl p-5 space-y-3 text-xs w-full`}>
              <h3 className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>Data Backup &amp; Restore</h3>
              <div className="flex flex-wrap gap-2">
                {activeRole === 'OWNER' && (
                  <button
                    type="button"
                    onClick={handleExportJSON}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Backup
                  </button>
                )}
                {activeRole === 'OWNER' && (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" /> Restore Backup
                  </button>
                )}
                <input aria-label="Choose a backup file" ref={fileRef} type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
                {activeRole === 'OWNER' && (
                  <>
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={async () => {
                        setBackupBusy(true);
                        try {
                          await apiClient.createBackup();
                          await loadCloudBackups();
                          showToast('Online backup saved.');
                        } catch (err) {
                          showToast(err.message, true);
                        } finally {
                          setBackupBusy(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      Save Online Backup
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!window.confirm('Clear all factory records and start fresh? Download a backup first if you need existing data.')) return;
                        factoryStore.startEmptyFactory();
                        showToast('Workspace cleared. Update your factory profile to continue.');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear Workspace
                    </button>
                  </>
                )}
              </div>
              {activeRole === 'OWNER' && cloudBackups.length > 0 && (
                <div className="pt-2 border-t border-stone-200/70 space-y-1.5 max-h-40 overflow-y-auto">
                  <p className="text-xs">Showing {cloudBackups.length} backups. Your last 20 automatic and 25 manual backups are kept. Recovery checkpoints are preserved.</p>
                  {cloudBackups.map((b) => (
                    <div key={b.id} className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${theme.subtleBg}`}>
                      <span className="text-xs break-words">
                        <strong>{backupName(b.reason)}</strong> · #{b.version} · {new Date(b.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}{' '}
                        IST · {Number.isFinite(b.stored_bytes) && b.stored_bytes < b.size_bytes
                          ? <span title={'Original '+backupSize(b.size_bytes)}>{backupSize(b.stored_bytes)} stored</span>
                          : backupSize(b.size_bytes)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (
                            !window.confirm(
                              `Replace current records with backup #${b.version} from ${new Date(b.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST?`
                            )
                          )
                            return;
                          try {
                            const res = await apiClient.restoreBackup(b.id, factoryStore.remoteVersion);
                            factoryStore.applyRemoteState(res.state, res.version);
                            factoryStore.remoteInquiryRevision = Number(res.inquiryRevision || 0);
                            factoryStore.remoteStateProjection = res.stateProjection || '';
                            showToast(`Records restored from backup #${b.version}.`);
                          } catch (err) {
                            showToast(err.message, true);
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px] shrink-0 cursor-pointer"
                      >
                        Restore
                      </button>
                    </div>
                  ))}
                  {more && (
                    <button type="button" className="font-bold p-2" onClick={() => loadCloudBackups(true)}>
                      Older backups
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <form onSubmit={handleSaveSettings} className={`${settingsTab === 'profile' ? 'space-y-4' : 'hidden'} text-xs w-full`}>
            {missingInvoiceIssuerFields(settingsDraft).length > 0 && (
              <p className="text-xs rounded-xl px-3.5 py-2.5 bg-amber-100 border border-amber-300 text-amber-950 font-semibold">
                GST billing profile is incomplete: {missingInvoiceIssuerFields(settingsDraft).join(', ')}. GSTIN may be left blank if you only issue Non-GST bills.
              </p>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
              <div className={`${theme.cardBg} h-full rounded-2xl p-5 space-y-3 border-t-4 border-t-amber-500`}>
                <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
                  <Settings className="w-4 h-4 text-amber-600" /> Factory &amp; Address
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Factory Name *" className="sm:col-span-2">
                    <input aria-label="Factory Name" type="text" required value={settingsDraft.factoryName} onChange={(e) => setSettingsDraft({ ...settingsDraft, factoryName: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-bold ${theme.inputBg}`} />
                  </Field>
                  <Field label="Factory Address *" className="sm:col-span-2">
                    <input aria-label="Factory Address" type="text" required value={settingsDraft.address || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, address: e.target.value })} className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`} />
                  </Field>
                  <Field label="State Code (2 digits) *">
                    <input aria-label="Factory State Code" type="text" inputMode="numeric" pattern="[0-9]{2}" maxLength={2} placeholder="e.g. 09" required value={settingsDraft.stateCode || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, stateCode: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                  <Field label="Factory Phone">
                    <input aria-label="Phone" type="text" placeholder="Mobile / Landline" value={settingsDraft.phone || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, phone: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                </div>
              </div>

              <div className={`${theme.cardBg} h-full rounded-2xl p-5 space-y-3 border-t-4 border-t-indigo-600`}>
                <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
                  <ShieldCheck className="w-4 h-4 text-indigo-600" /> GST &amp; Invoice Prefixes
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="GSTIN (leave blank if Non-GST)" className="sm:col-span-2">
                    <input aria-label="GSTIN" type="text" placeholder="09ABCDE1234F1Z5" value={settingsDraft.gstin || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, gstin: e.target.value.toUpperCase() })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                  <Field label="Default HSN Code">
                    <input aria-label="HSN" type="text" placeholder="4412" value={settingsDraft.hsnCode || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, hsnCode: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                  <Field label="Default GST %">
                    <input aria-label="Default GST Rate" type="number" min="0" max="28" step="0.5" value={settingsDraft.defaultGstRate ?? 18} onChange={(e) => setSettingsDraft({ ...settingsDraft, defaultGstRate: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                  <Field label="GST Invoice Prefix">
                    <input aria-label="GST Prefix" type="text" placeholder="GST-" value={settingsDraft.gstPrefix || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, gstPrefix: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                  <Field label="Non-GST Bill Prefix">
                    <input aria-label="Non-GST prefix" type="text" placeholder="NG-" value={settingsDraft.nonGstPrefix || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, nonGstPrefix: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                  </Field>
                </div>
              </div>
            </div>

            <div className={`${theme.cardBg} rounded-2xl p-5 space-y-3 border-t-4 border-t-emerald-600`}>
              <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
                <Coins className="w-4 h-4 text-emerald-600" /> Bank Details &amp; Invoice Footer
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Bank Name">
                  <input aria-label="Bank Name" type="text" value={settingsDraft.bankName || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, bankName: e.target.value })} className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`} />
                </Field>
                <Field label="Account Number">
                  <input aria-label="Account No" type="text" value={settingsDraft.accountNo || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, accountNo: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`} />
                </Field>
                <Field label="IFSC Code">
                  <input aria-label="IFSC" type="text" value={settingsDraft.ifsc || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, ifsc: e.target.value })} className={`w-full px-3 py-2 rounded-xl font-mono uppercase ${theme.inputBg}`} />
                </Field>
              </div>
              <Field label="Custom Invoice Terms / Footer Note">
                <textarea aria-label="Custom Invoice Terms / Footer Note" rows={2} value={settingsDraft.invoiceTerms || ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, invoiceTerms: e.target.value })} className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`} />
              </Field>
              <div className="flex justify-end pt-1">
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 font-black uppercase cursor-pointer shadow">
                  Save Company &amp; GST Settings
                </button>
              </div>
            </div>
          </form>
          </div>
        </div>
      )}
    </div>
  );
}
