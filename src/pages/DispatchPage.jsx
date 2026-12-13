import React, { useState } from 'react';
import { factoryStore } from '../services/factoryStore';
import { dispatchLines } from '../utils/dispatch';
import { todayISO } from '../utils/plywoodMath';
import { whatsappLink } from '../utils/sharing';

const input = 'rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const action = 'rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white';

export default function DispatchPage({ data, showToast }) {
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

  return <div className="space-y-5 text-stone-900">
    <header><h2 className="text-xl font-black">Dispatch & Delivery</h2>
      <p className="text-sm text-stone-600">Track billed goods from factory gate to customer receipt.</p></header>
    {error && <p role="alert" className="rounded-lg bg-rose-100 p-3 text-sm text-rose-800">{error}</p>}
    <section className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h3 className="font-bold">Create Dispatch</h3>
      <select className={input + ' w-full'} value={billId} onChange={(event) => { setBillId(event.target.value); setQuantities({}); }}>
        <option value="">Select invoice or challan</option>
        {activeBills.map((item) => <option key={item.id} value={item.id}>{item.billNumber} · {item.partyName}</option>)}
      </select>
      {bill && <>
        <div className="grid gap-2 sm:grid-cols-2">
          {lines.map((line) => <label key={line.productId} className="flex items-center justify-between gap-2 rounded-lg border p-2 text-sm">
            <span>{line.name}<span className="block text-xs text-stone-500">Billed {line.billed} · Available to dispatch {line.available} sheets</span></span>
            <input aria-label={`${line.name} sheets to dispatch`} className={input + ' w-24'} type="number" min="0" max={line.available} step="1" value={quantities[line.productId] || ''} onChange={(event) => setQuantities({ ...quantities, [line.productId]: event.target.value })} />
          </label>)}
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs">Dispatch date<input className={input + ' mt-1 w-full'} type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></label>
          <input className={input} placeholder="Vehicle number *" value={form.vehicleNo} onChange={(event) => setForm({ ...form, vehicleNo: event.target.value })} />
          <input className={input} placeholder="Transporter / driver *" value={form.transporter} onChange={(event) => setForm({ ...form, transporter: event.target.value })} />
          <input className={input} placeholder="LR / docket number" value={form.lrNumber} onChange={(event) => setForm({ ...form, lrNumber: event.target.value })} />
          <input className={input + ' sm:col-span-2'} placeholder="Loading or dispatch note" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
        </div>
        <button type="button" className={action} onClick={() => run(() => {
          factoryStore.createShipment({ billId, ...form, items: Object.entries(quantities).filter(([, qty]) => Number(qty) > 0).map(([productId, qty]) => ({ productId, qty: Number(qty) })) });
          setQuantities({}); setForm({ date: todayISO(), vehicleNo: '', transporter: '', lrNumber: '', note: '' });
        }, 'Dispatch recorded.')}>Record Dispatch</button>
      </>}
    </section>
    <section className="space-y-3 rounded-xl bg-white p-4 shadow">
      <h3 className="font-bold">Delivery Register</h3>
      {activeBills.flatMap((item) => (item.shipments || []).map((shipment) => ({ bill: item, shipment }))).length === 0 &&
        <p className="text-sm text-stone-600">No dispatch recorded yet. Select a bill above to start.</p>}
      {activeBills.flatMap((item) => (item.shipments || []).map((shipment) => ({ bill: item, shipment })))
        .map(({ bill: item, shipment }) => {
          const draft = deliveries[shipment.id] || { date: todayISO(), receivedBy: '', proofNote: '' };
          return <article key={shipment.id} className="space-y-2 rounded-lg border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2"><strong>{shipment.number} · {item.partyName}</strong><span className="font-semibold">{shipment.status}</span></div>
            <p>{shipment.date} · {shipment.vehicleNo} · {shipment.transporter}{shipment.lrNumber ? ` · LR ${shipment.lrNumber}` : ''}</p>
            <p>Goods: {shipment.items.map((line) => `${item.items.find((entry) => entry.productId === line.productId)?.name || line.productId} — ${line.qty} sheets`).join(' · ')}</p>
            <button type="button" className="text-xs font-semibold text-emerald-800 underline" onClick={() => run(() => {
              const party = data.parties.find((entry) => entry.id === item.partyId);
              const message = `${data.settings.factoryName} delivery update\n${shipment.number} for ${item.billNumber}\n${shipment.items.map((line) => `${item.items.find((entry) => entry.productId === line.productId)?.name || line.productId}: ${line.qty} sheets`).join('\n')}\nVehicle: ${shipment.vehicleNo}\nStatus: ${shipment.status}`;
              window.open(whatsappLink(party?.phone, message), '_blank', 'noopener,noreferrer');
            }, 'WhatsApp draft opened.')}>Share delivery update</button>
            {shipment.note && <p>Dispatch note: {shipment.note}</p>}
            {shipment.status === 'DELIVERED' && <p>Delivered {shipment.deliveredOn} · Received by {shipment.receivedBy}{shipment.proofNote ? ` · Proof: ${shipment.proofNote}` : ''}</p>}
            {shipment.status === 'CANCELLED' && <p>Cancelled: {shipment.cancelReason}</p>}
            {shipment.status === 'DISPATCHED' && <div className="space-y-2 border-t pt-2">
              <div className="grid gap-2 sm:grid-cols-3">
                <input className={input} type="date" aria-label="Delivery date" value={draft.date} onChange={(event) => setDeliveries({ ...deliveries, [shipment.id]: { ...draft, date: event.target.value } })} />
                <input className={input} placeholder="Received by *" value={draft.receivedBy} onChange={(event) => setDeliveries({ ...deliveries, [shipment.id]: { ...draft, receivedBy: event.target.value } })} />
                <input className={input} placeholder="Proof / delivery note" value={draft.proofNote} onChange={(event) => setDeliveries({ ...deliveries, [shipment.id]: { ...draft, proofNote: event.target.value } })} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={action} onClick={() => run(() => factoryStore.confirmDelivery({ billId: item.id, shipmentId: shipment.id, ...draft }), 'Delivery confirmed.')}>Confirm Delivery</button>
                <button type="button" className="rounded-lg bg-rose-100 px-3 py-2 font-semibold text-rose-800" onClick={() => {
                  const reason = window.prompt('Reason to cancel this dispatch');
                  if (reason !== null) run(() => factoryStore.cancelShipment({ billId: item.id, shipmentId: shipment.id, reason }), 'Dispatch cancelled.');
                }}>Cancel Dispatch</button>
              </div>
            </div>}
          </article>;
        })}
    </section>
  </div>;
}
