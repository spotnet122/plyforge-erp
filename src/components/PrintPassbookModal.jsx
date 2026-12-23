import React, { useMemo, useState } from 'react';
import { X, Printer, Send, BookOpen } from 'lucide-react';
import { fmtINR } from '../utils/plywoodMath';
import { whatsappLink } from '../utils/sharing';

export default function PrintPassbookModal({ party, data, onClose }) {
  const [waError, setWaError] = useState('');
  const entries = useMemo(() => {
    if (!party || !data) return [];
    const list = [];

    (data.bills || [])
      .filter((b) => b.partyId === party.id && b.status !== 'VOID')
      .forEach((b) => {
        list.push({
          kind: 'SALE',
          date: b.date,
          ref: b.billNumber,
          desc: `${b.billType === 'GST' ? 'GST Sales' : 'Non-GST Sale'} (${(b.items || []).reduce((s, it) => s + Number(it.qty || 0), 0)} Sh)`,
          debit: Number(b.grandTotal || 0),
          credit: 0,
        });
      });

    (data.creditNotes || [])
      .filter((cn) => cn.partyId === party.id && data.bills.some((b) => b.billNumber === cn.origBillNumber && b.status !== 'VOID'))
      .forEach((cn) => {
        list.push({
          kind: 'NOTE',
          date: cn.date,
          ref: cn.billNumber,
          desc: `Sales Return (${cn.origBillNumber})`,
          debit: 0,
          credit: Number(cn.grandTotal || 0),
        });
      });

    (data.partyPayments || [])
      .filter((pp) => pp.partyId === party.id)
      .forEach((pp) => {
        list.push({
          kind: 'RECEIPT',
          date: pp.date,
          ref: pp.mode,
          desc: [pp.note || 'Payment Received', ...(pp.allocations || []).map((a) => a.billNumber + ' ' + fmtINR(a.amount))].join(' · '),
          debit: 0,
          credit: Number(pp.amount || 0),
        });
      });

    (data.customerRefunds || [])
      .filter((refund) => refund.partyId === party.id)
      .forEach((refund) => {
        list.push({ kind: 'REFUND', date: refund.date, ref: 'REFUND', desc: 'Credit note refund paid', debit: Number(refund.amount || 0), credit: 0 });
      });

    list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return list;
  }, [party, data]);

  if (!party) return null;

  const totalBilled = entries.filter((e) => e.kind === 'SALE').reduce((s, e) => s + e.debit, 0);
  const refunds = entries.filter((e) => e.kind === 'REFUND').reduce((s, e) => s + e.debit, 0);
  const receipts = entries.filter((e) => e.kind === 'RECEIPT').reduce((s, e) => s + e.credit, 0);
  const notes = entries.filter((e) => e.kind === 'NOTE').reduce((s, e) => s + e.credit, 0);
  const unrefunded = data.creditNotes.filter((n) => n.partyId === party.id).reduce((s, n) => s + Number(n.refundDue || 0) - Number(n.refundPaid || 0), 0);
  const opening = party.openingBalance ?? Number(party.balance) - unrefunded - totalBilled - refunds + receipts + notes;
  const totalCredited = entries.reduce((a, e) => a + e.credit, 0);

  const sendWhatsAppReminder = () => {
    const msg = `*${data.settings.factoryName} — Ledger Statement*\nParty: *${party.name}*\nOpening: ${fmtINR(opening)}\nRefunds paid: ${fmtINR(refunds)}\nTotal Billed: ${fmtINR(totalBilled)}\nTotal Paid/Credited: ${fmtINR(totalCredited)}\n*Current Closing Balance Due: ${fmtINR(party.balance)}*\nKindly clear pending balance at the earliest.`;
    try {
      setWaError('');
      window.open(whatsappLink(party.phone, msg), '_blank', 'noopener,noreferrer');
    } catch (error) {
      setWaError(error.message);
    }
  };

  return (
    <div className="print-preview fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto print:static print:p-0 print:bg-white">
      <div className="bg-white text-zinc-900 w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden print-only-sheet">
        <div className="no-print bg-zinc-900 text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold">
            <BookOpen className="w-4 h-4 text-rose-400" />
            <span>Dealer Khata Passbook Statement</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={sendWhatsAppReminder}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" /> WhatsApp Reminder
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-amber-400 text-zinc-950 flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print A4
            </button>
            <button aria-label="Close" type="button" onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {waError && (
          <p role="alert" className="no-print mx-4 mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {waError}
          </p>
        )}

        <div className="print-body p-6 space-y-4 text-xs">
          <div className="border-b-2 border-zinc-900 pb-3 flex justify-between items-start gap-3">
            <div>
              <h2 className="text-base font-black text-zinc-950">{data.settings.factoryName}</h2>
              <p className="text-[11px] text-zinc-500">{data.settings.address}</p>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Party Statement</div>
              <div className="font-black text-sm text-zinc-950">{party.name}</div>
              <div className="text-[11px] text-zinc-600">
                {party.city} • {party.phone}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center bg-zinc-50 p-3 rounded-xl border border-zinc-200">
            <div>
              <div className="text-xs">
                Opening {fmtINR(opening)} · Receipts {fmtINR(receipts)} · Credits {fmtINR(notes)} · Refunds {fmtINR(refunds)} · Refund due {fmtINR(unrefunded)}
              </div>{' '}
              <span className="text-[10px] text-zinc-500 block">Total Billed</span>
              <strong className="font-mono text-sm">{fmtINR(totalBilled)}</strong>
            </div>
            <div>
              <span className="text-[10px] text-zinc-500 block">Paid + Returns</span>
              <strong className="font-mono text-sm text-emerald-700">{fmtINR(totalCredited)}</strong>
            </div>
            <div>
              <span className="text-[10px] text-zinc-500 block">Closing Balance Due</span>
              <strong className="font-mono text-sm text-rose-700">{fmtINR(party.balance)}</strong>
            </div>
          </div>

          <table className="w-full text-left border border-zinc-300 border-collapse">
            <thead>
              <tr className="bg-zinc-900 text-white text-[10px] uppercase">
                <th className="py-2 px-3">Date</th>
                <th className="py-2 px-3">Ref / Mode</th>
                <th className="py-2 px-3">Particulars</th>
                <th className="py-2 px-3 text-right">Debit (Bill)</th>
                <th className="py-2 px-3 text-right">Credit (Paid)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 text-[11px]">
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-500">
                    No transactions logged yet.
                  </td>
                </tr>
              ) : (
                entries.map((e, i) => (
                  <tr key={i}>
                    <td className="py-2 px-3 font-mono">{e.date}</td>
                    <td className="py-2 px-3 font-mono font-bold">{e.ref}</td>
                    <td className="py-2 px-3">{e.desc}</td>
                    <td className="py-2 px-3 text-right font-mono text-rose-700">{e.debit > 0 ? fmtINR(e.debit) : '—'}</td>
                    <td className="py-2 px-3 text-right font-mono text-emerald-700 font-bold">{e.credit > 0 ? fmtINR(e.credit) : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
