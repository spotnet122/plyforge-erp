import {Report} from '../components/Operations.jsx'
import { ModalTrigger } from '../components/ErpUI.jsx';
import React, { useState } from 'react';
import { Truck, Send } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { dispatchLines } from '../utils/dispatch';
import { todayISO } from '../utils/plywoodMath';
import { whatsappLink } from '../utils/sharing';

export default function DispatchPage({ data, theme = {}, activeRole = 'OWNER', showToast }) {
  const t = {
    cardBg: theme.cardBg || 'bg-white border border-stone-200 shadow-sm',
    inputBg: theme.inputBg || 'border border-stone-300 bg-white text-stone-900',
    subtleBg: theme.subtleBg || 'bg-stone-50',
    divideCls: theme.divideCls || 'divide-stone-200',
    textMain: theme.textMain || 'text-stone-900',
    textSoft: theme.textSoft || 'text-stone-700',
    textMuted: theme.textMuted || 'text-stone-500',
  };
  const input = `rounded-xl px-3 py-2 text-xs ${t.inputBg}`;
  const action = 'rounded-xl bg-teal-600 hover:bg-teal-700 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer transition';

  const [billId, setBillId] = useState('');
  const [form, setForm] = useState({ date: todayISO(), vehicleNo: '', transporter: '', lrNumber: '', note: '' });
  const [quantities, setQuantities] = useState({});
  const [deliveries, setDeliveries] = useState({});
  const [error, setError] = useState('');
  const bill = data.bills.find((item) => item.id === billId && item.status !== 'VOID');
  const lines = bill ? dispatchLines(bill, data.creditNotes) : [];
  const activeBills = data.bills.filter((item) => item.status !== 'VOID');

  const run = (fn, message) => {
    try { fn(); setError(''); showToast(message); }
    catch (cause) { setError(cause.message); }
  };

  return (
    <div className="space-y-4 animate-enter">
      <header className="flex items-center gap-2.5 min-w-0">
        <span className="p-2 rounded-xl bg-teal-100 text-teal-700 shrink-0"><Truck className="w-4 h-4" /></span>
        <div className="min-w-0">
          <h2 className={`text-base sm:text-lg font-black truncate ${t.textMain}`}>Dispatch &amp; Delivery</h2>
          <p className={`text-[11px] truncate ${t.textMuted}`}>Track billed goods from factory gate to customer receipt.</p>
        </div>
      </header>
      {error && <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{error}</p>}
      <section className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
        <h3 className={`text-xs font-black uppercase tracking-wider ${t.textMain}`}>Create Dispatch</h3>
        <select aria-label="Select sales bill" className={input + ' w-full'} value={billId} onChange={(event) => { setBillId(event.target.value); setQuantities({}); }}>
          <option value="">Select sales bill</option>
          {activeBills.map((item) => <option key={item.id} value={item.id}>{item.billNumber} · {item.partyName}</option>)}
        </select>
        {bill && <>
          <div className="grid gap-2 sm:grid-cols-2">
            {lines.map((line) => (
              <label key={line.productId} className={`flex items-center justify-between gap-2 rounded-xl border border-stone-200/70 p-2.5 text-xs ${t.subtleBg}`}>
                <span>
                  <strong className={t.textMain}>{line.name}</strong>
                  <span className={`block text-[11px] ${t.textMuted}`}>Billed {line.billed} · Available to dispatch {line.available} sheets</span>
                </span>
                <input
                  aria-label={`${line.name} sheets to dispatch`}
                  className={input + ' w-24 font-mono font-bold text-right'}
                  type="number"
                  min="0"
                  max={line.available}
                  step="1"
                  value={quantities[line.productId] || ''}
                  onChange={(event) => setQuantities({ ...quantities, [line.productId]: event.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className={`text-[11px] font-bold ${t.textSoft}`}>Dispatch date<input className={input + ' mt-1 w-full'} type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
            <input aria-label="Vehicle number *" className={input} placeholder="Vehicle number *" value={form.vehicleNo} onChange={(event) => setForm({ ...form, vehicleNo: event.target.value })} />
            <input aria-label="Transporter / driver *" className={input} placeholder="Transporter / driver *" value={form.transporter} onChange={(event) => setForm({ ...form, transporter: event.target.value })} />
            <input aria-label="LR / docket number" className={input} placeholder="LR / docket number" value={form.lrNumber} onChange={(event) => setForm({ ...form, lrNumber: event.target.value })} />
            <input aria-label="Loading or dispatch note" className={input + ' sm:col-span-2'} placeholder="Loading or dispatch note" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </div>
          <button
            type="button"
            className={action}
            onClick={() => run(() => {
              factoryStore.createShipment({ billId, ...form, items: Object.entries(quantities).filter(([, qty]) => Number(qty) > 0).map(([productId, qty]) => ({ productId, qty: Number(qty) })) });
              setQuantities({}); setForm({ date: todayISO(), vehicleNo: '', transporter: '', lrNumber: '', note: '' });
            }, 'Dispatch recorded.')}
          >
            Record Dispatch
          </button>
        </>}
      </section>

      <section className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
        <h3 className={`text-xs font-black uppercase tracking-wider ${t.textMain}`}>Delivery Register</h3>
        {activeBills.flatMap((item) => (item.shipments || []).map((shipment) => ({ bill: item, shipment }))).length === 0 &&
          <p className={`text-xs ${t.textMuted}`}>No dispatch recorded yet. Select a bill above to start.</p>}
        {activeBills.flatMap((item) => (item.shipments || []).map((shipment) => ({ bill: item, shipment })))
          .map(({ bill: item, shipment }) => {
            const draft = deliveries[shipment.id] || { date: todayISO(), receivedBy: '', proofNote: '' };
            return (
              <article key={shipment.id} className={`space-y-2 rounded-xl border border-stone-200/70 p-3.5 text-xs ${t.subtleBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className={t.textMain}>{shipment.number} · {item.partyName}</strong>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    shipment.status === 'DELIVERED' ? 'bg-emerald-100 text-emerald-800'
                      : shipment.status === 'CANCELLED' ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-900'
                  }`}>{shipment.status}</span>
                </div>
                <p className={t.textSoft}>{shipment.date} · {shipment.vehicleNo} · {shipment.transporter}{shipment.lrNumber ? ` · LR ${shipment.lrNumber}` : ''}</p>
                <p className={t.textMain}>Goods: {shipment.items.map((line) => `${item.items.find((entry) => entry.productId === line.productId)?.name || line.productId} — ${line.qty} sheets`).join(' · ')}</p>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                  onClick={() => run(() => {
                    const party = data.parties.find((entry) => entry.id === item.partyId);
                    const message = `${data.settings.factoryName} delivery update\n${shipment.number} for ${item.billNumber}\n${shipment.items.map((line) => `${item.items.find((entry) => entry.productId === line.productId)?.name || line.productId}: ${line.qty} sheets`).join('\n')}\nVehicle: ${shipment.vehicleNo}\nStatus: ${shipment.status}`;
                    window.open(whatsappLink(party?.phone, message), '_blank', 'noopener,noreferrer');
                  }, 'WhatsApp draft opened.')}
                >
                  <Send className="w-3 h-3" /> Share delivery update
                </button>
                <ModalTrigger theme={theme} label="Shipment Slip (Print / PDF)" title={`Delivery Slip · ${shipment.number}`} maxWidth="max-w-3xl">
                  <Report title={'Delivery slip · '+shipment.number+' · '+shipment.status} company={data.settings} headers={['Bill','Product','Pieces']} rows={shipment.items.map(x=>[item.billNumber,item.items.find(i=>i.productId===x.productId)?.name,x.qty])} summary={[item.partyName,shipment.date,shipment.vehicleNo,shipment.transporter,shipment.lrNumber,shipment.note].filter(Boolean).join(' · ')} slip/>
                </ModalTrigger>
 {shipment.note && <p className={t.textSoft}>Dispatch note: {shipment.note}</p>}
                {shipment.status === 'DELIVERED' && <p className="text-emerald-700 font-semibold">Delivered {shipment.deliveredOn} · Received by {shipment.receivedBy}{shipment.proofNote ? ` · Proof: ${shipment.proofNote}` : ''}</p>}
                {shipment.status === 'CANCELLED' && <p className="text-rose-700 font-semibold">Cancelled: {shipment.cancelReason}</p>}
                {shipment.status === 'DISPATCHED' && (
                  <div className="space-y-2 border-t border-stone-200/70 pt-2">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input className={input} type="date" aria-label="Delivery date" value={draft.date} onChange={(event) => setDeliveries({ ...deliveries, [shipment.id]: { ...draft, date: event.target.value } })} />
                      <input aria-label="Received by *" className={input} placeholder="Received by *" value={draft.receivedBy} onChange={(event) => setDeliveries({ ...deliveries, [shipment.id]: { ...draft, receivedBy: event.target.value } })} />
                      <input aria-label="Proof / delivery note" className={input} placeholder="Proof / delivery note" value={draft.proofNote} onChange={(event) => setDeliveries({ ...deliveries, [shipment.id]: { ...draft, proofNote: event.target.value } })} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={action} onClick={() => run(() => factoryStore.confirmDelivery({ billId: item.id, shipmentId: shipment.id, ...draft }), 'Delivery confirmed.')}>Confirm Delivery</button>
                      <button
                        type="button"
                        className="rounded-xl bg-rose-100 px-3 py-2 font-bold text-rose-800 cursor-pointer"
                        onClick={() => {
                          const reason = window.prompt('Reason to cancel this dispatch');
                          if (reason !== null) run(() => factoryStore.cancelShipment({ billId: item.id, shipmentId: shipment.id, reason }), 'Dispatch cancelled.');
                        }}
                      >
                        Cancel Dispatch
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
      </section>
    </div>
  );
}
