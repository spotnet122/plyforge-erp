import { ArrowRight } from 'lucide-react';
import React from 'react';
import { X, Printer, Wallet, Send } from 'lucide-react';
import { fmtINR } from '../utils/plywoodMath';
import { whatsappLink } from '../utils/sharing';
import { correctionState } from '../utils/workforceAudit.js';

export default function PrintPayslipModal({ payout, settings, employees = [], onClose }) {
  if (!payout) return null;
  const emp = employees.find((e) => e.id === payout.empId);
  const shareWhatsApp = () => {
    const msg = `*${settings.factoryName || 'SSM Infratech'} — Salary Slip*\nWorker: *${payout.empName}*\nPeriod: ${payout.periodLabel}\nGross: ${fmtINR(payout.grossEarned)}\nAdvance Deducted: -${fmtINR(payout.advanceDeducted)}\n*Net Paid: ${fmtINR(payout.netPaid)}* (${payout.mode})`;
    try {
      window.open(whatsappLink(emp?.phone, msg), '_blank', 'noopener,noreferrer');
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="print-preview fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto print:static print:p-0 print:bg-white">
      <div className="bg-white text-zinc-900 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden print-only-sheet">
        <div className="no-print bg-zinc-900 text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <span>Factory Salary / Wage Settlement Slip</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={shareWhatsApp}
              className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white hover:bg-emerald-500 flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" /> WhatsApp
            </button>
            <button
              type="button"
              onClick={() => {
                const prev = document.title;
                document.title = `Payslip-${payout.empName}-${payout.date}`;
                window.print();
                window.setTimeout(() => {
                  document.title = prev;
                }, 500);
              }}
              className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-amber-400 text-zinc-950 hover:bg-amber-300 flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
            <button aria-label="Close" type="button" onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="print-body p-6 space-y-4 text-xs">
          <div className="border-b-2 border-zinc-900 pb-3 flex justify-between items-start gap-3">
            <div>
              <h2 className="text-base font-black text-zinc-950">{settings.factoryName}</h2>
              <p className="text-[11px] text-zinc-500">{settings.address}</p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-black uppercase bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0">
              {payout.payType === 'DAILY' ? 'Daily Wage Payout' : 'Monthly Salary'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 bg-zinc-50 p-3 rounded-xl border border-zinc-200">
            <div>
              <span className="text-[10px] text-zinc-500 block">Worker / Staff Name</span>
              <strong className="text-sm text-zinc-950">{payout.empName}</strong>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-zinc-500 block">Settlement Date</span>
              <strong className="font-mono text-zinc-900">{payout.date}</strong>
            </div>
            <div>
              <span className="text-[10px] text-zinc-500 block">Period</span>
              <strong className="text-zinc-900">{payout.periodLabel}</strong>
            </div>
            <div className="text-right">
              <span className="text-[10px] text-zinc-500 block">Mode</span>
              <strong className="text-zinc-900">{payout.mode}</strong>
            </div>
          </div>

          <div className="border border-zinc-300 rounded-xl overflow-hidden">
            <div className="flex justify-between px-4 py-2.5 border-b border-zinc-200">
              <span>
                Attendance / Overtime ({payout.daysWorked} days • {payout.otHours} OT hrs)
              </span>
              <strong className="font-mono text-zinc-900">{fmtINR(payout.grossEarned)}</strong>
            </div>
            <div className="flex justify-between px-4 py-2.5 border-b border-zinc-200 text-rose-700">
              <span>Less: Kharchi / Advance Deducted</span>
              <strong className="font-mono">- {fmtINR(payout.advanceDeducted)}</strong>
            </div>
            <div className="flex justify-between px-4 py-3 bg-emerald-50 text-emerald-950 text-sm font-black">
              <span>Net Cash / Bank Paid</span>
              <span className="font-mono">{fmtINR(payout.netPaid)}</span>
            </div>
          </div>

          {payout.corrections?.map((c) => (
            <div key={c.id} className="text-xs">
              Correction on {c.recordedOn} for {c.date} · {c.before.status} ({c.before.otHours}h) <ArrowRight aria-hidden="true" className="inline-block size-3 align-middle" /> {c.after.status} ({c.after.otHours}h) · {c.reason} ·
              estimated difference {fmtINR(c.estimatedDifference)} · {correctionState(c).label} · original payment unchanged
              {c.settlement && ` · Settled ${c.settlement.date} · ${c.settlement.mode || 'noncash'} · Ref ${c.settlement.reference}`}
            </div>
          ))}
          <div className="grid grid-cols-2 gap-8 pt-6 text-[11px] text-zinc-600">
            <div className="border-t border-zinc-400 pt-1">Worker Thumb / Signature</div>
            <div className="border-t border-zinc-400 pt-1 text-right font-bold text-zinc-900">Authorized Munim / Owner</div>
          </div>
        </div>
      </div>
    </div>
  );
}
