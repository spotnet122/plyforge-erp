import { productionOutput } from '../utils/factoryCEO.js';
import React, { useMemo } from 'react';
import {
  Layers,
  Factory,
  Receipt,
  Users,
  AlertTriangle,
  ArrowUpRight,
  ArrowRight,
  Wallet,
  TrendingUp,
  FilePlus2,
  ClipboardCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import { fmtINR, todayISO } from '../utils/plywoodMath';
import { DataCard, DataTable, StatusBadge } from '../components/ErpUI.jsx';
import { documentSales, supplierBalances } from '../utils/finance.js';

export default function DashboardPage({ data, theme, activeRole = 'OWNER', onNavigate, onStartBill }) {
  const today = todayISO();
  const showCommercial = activeRole === 'OWNER';
  const canCreateBill = ['OWNER', 'OPERATOR'].includes(activeRole);

  const stats = useMemo(() => {
    const validBills = data.bills.filter((b) => b.status !== 'VOID');
    const gstBills = validBills.filter((b) => b.billType === 'GST');
    const nonGstBills = validBills.filter((b) => b.billType === 'NON_GST');

    const notesByBill = new Map();
    for(const c of data.creditNotes) if(c.status!=='VOID') {
      const v=notesByBill.get(c.origBillNumber)||{grandTotal:0,totalTaxAmt:0};
      v.grandTotal+=Number(c.grandTotal||0);v.totalTaxAmt+=Number(c.totalTaxAmt||0);
      notesByBill.set(c.origBillNumber,v);
    }
    const gross=(list,key)=>list.reduce((a,b)=>a+Number(b[key]||0)-Number(notesByBill.get(b.billNumber)?.[key]||0),0);
    const gstSales = gross(gstBills,'grandTotal');
    const nonGstSales = gross(nonGstBills,'grandTotal');
    const billing = documentSales(data.bills, data.creditNotes);
    const totalSales = billing.net;
    const totalGstCollected = gross(gstBills,'totalTaxAmt');

    const totalSheets = data.finishedProducts.reduce((a, p) => a + Number(p.sheetStock || 0), 0);
    const totalSqFt = data.finishedProducts.reduce((a, p) => a + Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32), 0);
    const stockValuation = data.finishedProducts.reduce(
      (a, p) => a + Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32) * Number(p.prodCostPerSqFt || 0),
      0
    );

    const totalReceivable = data.parties.reduce((a, p) => a + Number(p.balance || 0), 0);
    const supplierPosition = supplierBalances(data.suppliers);
    const todayOutput = productionOutput(data, today);
    const allOutput = productionOutput(data);

    const activeEmps = data.employees.filter((e) => e.active !== false);
    const presentToday = activeEmps.filter((e) => {
      const rec = data.attendance?.[`${e.id}__${today}`];
      return rec?.status === 'P' || rec?.status === 'HD';
    }).length;
    const totalAdvances = activeEmps.reduce((a, e) => a + Number(e.advanceBalance || 0), 0);

    const totalExpenses = data.expenses.filter((item) => item.status !== 'VOID').reduce((a, e) => a + Number(e.amount || 0), 0);
    const lowRaw = data.rawMaterials.filter((r) => Number(r.stockQty) <= Number(r.minQty));
    const lowFinished = data.finishedProducts.filter((p) => Number(p.sheetStock) <= Number(p.minStock));

    return {
      totalSales,
      billing,
      gstSales,
      nonGstSales,
      gstCount: gstBills.length,
      nonGstCount: nonGstBills.length,
      totalGstCollected,
      totalSheets,
      totalSqFt,
      stockValuation,
      totalReceivable,
      totalSupplierPayable: supplierPosition.payable,
      totalSupplierRefundDue: supplierPosition.receivable,
      todayOutput,
      allOutput,
      activeEmpCount: activeEmps.length,
      presentToday,
      totalAdvances,
      totalExpenses,
      lowRaw,
      lowFinished,
    };
  }, [data, today]);

  const gstPct = stats.totalSales > 0 ? Math.round((stats.gstSales / stats.totalSales) * 100) : 50;

  return (
    <div className="space-y-4 animate-enter">
      {/* Compact Hero Bar + Inline 1-Line Action Pills */}
      <div className="rounded-2xl bg-gradient-to-r from-[#2c190d] via-[#5c2b12] to-[#b45309] p-4 sm:p-5 text-white shadow-lg relative overflow-hidden">
        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-nowrap">
              <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-amber-400 text-zinc-950 px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0">
                <Sparkles className="w-3 h-3" /> Factory Live
              </span>
              <span className="text-[10px] text-amber-200/90 font-semibold truncate">
                {activeRole} Workspace
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-black tracking-tight truncate mt-1">{data.settings.factoryName}</h2>
          </div>

          {/* Crisp Non-Wrapping Action Grid */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
            {canCreateBill && (
              <>
                <button
                  type="button"
                  onClick={() => onStartBill('GST')}
                  className="px-3 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow whitespace-nowrap cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 shrink-0" /> + GST Bill
                </button>
                <button
                  type="button"
                  onClick={() => onStartBill('NON_GST')}
                  className="px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow whitespace-nowrap cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 shrink-0" /> + Non-GST
                </button>
              </>
            )}
            {['OWNER','OPERATOR'].includes(activeRole) && (
              <button
                type="button"
                onClick={() => onNavigate('production')}
                className="px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow whitespace-nowrap cursor-pointer"
              >
                <Factory className="w-3.5 h-3.5 shrink-0" /> Purchase &amp; PO
              </button>
            )}
            {['OWNER','OPERATOR'].includes(activeRole) && (
              <button
                type="button"
                onClick={() => onNavigate('contractor')}
                className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ClipboardCheck className="w-3.5 h-3.5 shrink-0" /> Contractors
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tight Symmetric 4-Card KPI Grid */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 items-stretch">
        {showCommercial ? (
          <div
            onClick={() => onNavigate('billing')}
            className={`${theme.cardBg} h-full flex flex-col justify-between rounded-2xl p-3.5 border-t-4 border-t-indigo-600 cursor-pointer hover:shadow-md transition min-w-0`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${theme.textMuted}`}>Net billing · all time</span>
              <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
            </div>
            <div className={`text-lg sm:text-xl font-black font-mono mt-1.5 truncate ${theme.textMain}`}>{fmtINR(stats.totalSales)}</div>
            <div className={`text-[10px] leading-relaxed mt-1 ${theme.textMuted}`}>Gross {fmtINR(stats.billing.gross)} · Credits {fmtINR(stats.billing.credits)}</div>
            <div className="flex items-center gap-1.5 mt-1.5 text-[10px] font-bold overflow-hidden">
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 whitespace-nowrap">GST {stats.gstCount}</span>
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 whitespace-nowrap">Non-GST {stats.nonGstCount}</span>
            </div>
          </div>
        ) : (
          <div
            onClick={() => onNavigate('stock')}
            className={`${theme.cardBg} rounded-2xl p-3.5 border-t-4 border-t-indigo-600 cursor-pointer hover:shadow-md transition min-w-0`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${theme.textMuted}`}>Active bills</span>
              <span className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </span>
            </div>
            <div className={`text-lg sm:text-xl font-black font-mono mt-1.5 truncate ${theme.textMain}`}>{stats.gstCount + stats.nonGstCount} Loads</div>
            <div className={`text-[10px] mt-1.5 font-semibold truncate ${theme.textSoft}`}>GST: {stats.gstCount} • Non-GST: {stats.nonGstCount}</div>
          </div>
        )}

        <div
          onClick={() => onNavigate('stock')}
          className={`${theme.cardBg} rounded-2xl p-3.5 border-t-4 border-t-blue-600 cursor-pointer hover:shadow-md transition min-w-0`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${theme.textMuted}`}>Ready stock</span>
            <span className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-black font-mono mt-1.5 truncate ${theme.textMain}`}>{stats.totalSheets.toLocaleString('en-IN')} Sh</div>
          <div className={`text-[10px] mt-1.5 font-semibold truncate ${theme.textSoft}`}>
            <strong className="font-mono">{stats.totalSqFt.toLocaleString('en-IN')}</strong> Sq.Ft {showCommercial && `• ${fmtINR(stats.stockValuation)}`}
          </div>
        </div>

        <div
          onClick={() => onNavigate('production')}
          className={`${theme.cardBg} rounded-2xl p-3.5 border-t-4 border-t-emerald-600 cursor-pointer hover:shadow-md transition min-w-0`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${theme.textMuted}`}>Accepted today</span>
            <span className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Factory className="w-4 h-4" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-black font-mono mt-1.5 truncate ${theme.textMain}`}>
            {stats.todayOutput.accepted} <span className={`text-xs font-bold ${theme.textMuted}`}>pieces</span>
          </div>
          <div className="text-[10px] mt-1.5 font-semibold text-emerald-600">
            Contractors: {stats.todayOutput.contractor} today
            <span className={`block ${theme.textMuted}`}>All time {stats.allOutput.accepted} pieces</span>
          </div>
        </div>

        <div
          onClick={() => onNavigate('workforce')}
          className={`${theme.cardBg} rounded-2xl p-3.5 border-t-4 border-t-rose-500 cursor-pointer hover:shadow-md transition min-w-0`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${theme.textMuted}`}>Haziri &amp; Kharchi</span>
            <span className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className={`text-lg sm:text-xl font-black font-mono mt-1.5 truncate ${theme.textMain}`}>
            {stats.presentToday}/{stats.activeEmpCount} <span className={`text-xs font-bold ${theme.textMuted}`}>In</span>
          </div>
          <div className={`text-[10px] mt-1.5 font-semibold truncate ${theme.textSoft}`}>
            {showCommercial ? <>Adv: <strong className="text-rose-600 font-mono">{fmtINR(stats.totalAdvances)}</strong></> : 'Daily attendance'}
          </div>
        </div>
      </div>

      {/* Symmetric Dual Split & Alerts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {showCommercial && (
          <div className={`h-full flex flex-col justify-between ${theme.cardBg} rounded-2xl p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className={`font-extrabold text-xs sm:text-sm flex items-center gap-1.5 ${theme.textMain}`}>
                <TrendingUp className="w-4 h-4 text-orange-500 shrink-0" />
                GST vs Non-GST &amp; Payables Summary
              </h3>
              {activeRole === 'OWNER' && (
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="text-[11px] font-bold text-orange-600 hover:underline flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                >
                  Reports <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] font-bold gap-2">
                <span className="text-indigo-600 truncate">GST ({gstPct}%): {fmtINR(stats.gstSales)}</span>
                <span className="text-amber-600 truncate text-right">Non-GST ({100 - gstPct}%): {fmtINR(stats.nonGstSales)}</span>
              </div>
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-amber-100">
                <div className="bg-gradient-to-r from-indigo-600 to-violet-500 h-full" style={{ width: `${gstPct}%` }} />
                <div className="bg-gradient-to-r from-amber-400 to-orange-500 h-full" style={{ width: `${100 - gstPct}%` }} />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className={`${theme.subtleBg} rounded-xl p-2.5 min-w-0`}>
                <span className={`text-[9px] font-bold uppercase block truncate ${theme.textMuted}`}>GST Tax Output</span>
                <div className="text-xs sm:text-sm font-black font-mono text-indigo-600 truncate mt-0.5">{fmtINR(stats.totalGstCollected)}</div>
              </div>
              <div className={`${theme.subtleBg} rounded-xl p-2.5 min-w-0`}>
                <span className={`text-[9px] font-bold uppercase block truncate ${theme.textMuted}`}>Dealer Udhaar</span>
                <div className="text-xs sm:text-sm font-black font-mono text-rose-600 truncate mt-0.5">{fmtINR(stats.totalReceivable)}</div>
              </div>
              <div className={`${theme.subtleBg} rounded-xl p-2.5 min-w-0`}>
                <span className={`text-[9px] font-bold uppercase block truncate ${theme.textMuted}`}>Pay suppliers</span>
                <div className="text-xs sm:text-sm font-black font-mono text-orange-600 truncate mt-0.5">{fmtINR(stats.totalSupplierPayable)}</div>
                <div className={`text-[10px] font-semibold mt-1 ${theme.textMuted}`}>Due back: <strong className="font-mono text-emerald-600">{fmtINR(stats.totalSupplierRefundDue)}</strong></div>
              </div>
              <div className={`${theme.subtleBg} rounded-xl p-2.5 min-w-0`}>
                <span className={`text-[9px] font-bold uppercase block truncate ${theme.textMuted}`}>Expenses</span>
                <div className="text-xs sm:text-sm font-black font-mono text-amber-600 truncate mt-0.5">{fmtINR(stats.totalExpenses)}</div>
              </div>
            </div>
          </div>
        )}

        <div className={`${!showCommercial ? 'lg:col-span-2' : ''} h-full flex flex-col ${theme.cardBg} rounded-2xl p-4 space-y-2.5`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className={`font-extrabold text-xs sm:text-sm flex items-center gap-1.5 ${theme.textMain}`}>
              <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              Reorder Alerts
            </h3>
            {showCommercial && (
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Wallet className="w-3 h-3" /> Party Khata
              </button>
            )}
          </div>

          {stats.lowRaw.length === 0 && stats.lowFinished.length === 0 ? (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              All Raw Materials &amp; Finished Plywood SKUs are above minimum stock levels.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {stats.lowFinished.map((p) => (
                <div key={p.id} className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-rose-950 truncate">{p.name} ({p.thickness})</span>
                  <span className="font-mono font-black text-rose-700 bg-white px-2 py-0.5 rounded border border-rose-200 shrink-0 whitespace-nowrap">
                    {p.sheetStock} Sh
                  </span>
                </div>
              ))}
              {stats.lowRaw.map((r) => (
                <div key={r.id} className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-amber-950 truncate">{r.name}</span>
                  <span className="font-mono font-black text-amber-800 bg-white px-2 py-0.5 rounded border border-amber-200 shrink-0 whitespace-nowrap">
                    {r.stockQty} {r.unit}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Clean Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <DataCard
          theme={theme}
          title="Recent Sales Bills"
          toolbar={
            showCommercial ? (
              <button type="button" onClick={() => onNavigate('billing')} className="text-[11px] font-bold text-indigo-600 cursor-pointer">
                View All <ArrowRight aria-hidden="true" className="inline-block size-3.5 align-middle" />
              </button>
            ) : null
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[360px]"
            emptyText="No sales bills yet."
            headers={[
              { label: 'Bill / Party' },
              { label: 'Type', align: 'center' },
              { label: showCommercial ? 'Amount' : 'Sheets', align: 'right' },
            ]}
            rows={data.bills.slice(0, 5).map((b) => (
              <tr key={b.id} className={theme.tableRowHover}>
                <td className="px-3.5 py-2">
                  <div className="font-mono font-bold">{b.billNumber}</div>
                  <div className={`text-[10px] truncate max-w-[180px] ${theme.textMuted}`}>{b.partyName}</div>
                </td>
                <td className="px-3.5 py-2 text-center">
                  <StatusBadge tone={b.status === 'VOID' ? 'rose' : b.billType === 'GST' ? 'indigo' : 'amber'}>
                    {b.status === 'VOID' ? 'VOID' : b.billType === 'GST' ? 'GST' : 'Non-GST'}
                  </StatusBadge>
                </td>
                <td className={`px-3.5 py-2 text-right font-mono font-black tabular-nums ${b.status === 'VOID' ? 'line-through opacity-50' : ''}`}>
                  {!showCommercial ? `${(b.items || []).reduce((s, it) => s + Number(it.qty || 0), 0)} Sh` : fmtINR(b.grandTotal)}
                </td>
              </tr>
            ))}
          />
        </DataCard>

        <DataCard
          theme={theme}
          title="Recent Contractor Jobs"
          toolbar={
            <button type="button" onClick={() => onNavigate('contractor')} className="text-[11px] font-bold text-amber-600 cursor-pointer">
              Contractors <ArrowRight aria-hidden="true" className="inline-block size-3.5 align-middle" />
            </button>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[360px]"
            emptyText="No contractor jobs issued yet."
            headers={[
              { label: 'Job / Contractor' },
              { label: 'Status', align: 'center' },
              { label: 'Output / Mats', align: 'right' },
            ]}
            rows={(data.contractJobs || []).slice(0, 5).map((j) => {
              const okQty = (j.outputs || []).reduce((s, o) => s + Number(o.goodQty || 0), 0);
              return (
                <tr key={j.id} className={theme.tableRowHover}>
                  <td className="px-3.5 py-2">
                    <div className="font-mono font-bold">{j.number}</div>
                    <div className={`text-[10px] truncate max-w-[180px] ${theme.textMuted}`}>{j.contractorName} · {j.date}</div>
                  </td>
                  <td className="px-3.5 py-2 text-center">
                    <StatusBadge tone={j.status === 'SETTLED' ? 'emerald' : j.status === 'APPROVED' ? 'indigo' : j.status === 'RECEIVED' ? 'amber' : 'sky'}>
                      {j.status}
                    </StatusBadge>
                  </td>
                  <td className="px-3.5 py-2 text-right font-mono font-bold tabular-nums">
                    {okQty > 0 ? `+${okQty} OK` : `${(j.materials || []).length} mat`}
                  </td>
                </tr>
              );
            })}
          />
        </DataCard>
      </div>
    </div>
  );
}
