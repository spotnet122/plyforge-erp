import React, { useState } from 'react';
import { factoryStore } from '../services/factoryStore';
import { fmtINR, todayISO } from '../utils/plywoodMath';

const field = 'rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900';
const button = 'rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white';

export default function ContractorPage({ data, showToast }) {
  const [error, setError] = useState('');
  const [contractor, setContractor] = useState({ name: '', phone: '', ratePerSheet: '' });
  const [issue, setIssue] = useState({ contractorId: '', rawId: '', qty: '', date: todayISO(), note: '' });
  const [materials, setMaterials] = useState([]);
  const [receipt, setReceipt] = useState({ jobId: '', productId: '', goodQty: '', rejectedQty: '' });
  const [outputs, setOutputs] = useState([]);
  const [returns, setReturns] = useState({});
  const [waste, setWaste] = useState({});
  const [payment, setPayment] = useState({});
  const [quality, setQuality] = useState({ target: '', qty: '', outcome: 'REWORK', reason: '' });
  const [rework, setRework] = useState({});
  const selectedJob = (data.contractJobs || []).find((job) => job.id === receipt.jobId);

  const run = (action, message) => {
    try {
      action();
      setError('');
      showToast(message);
    } catch (cause) {
      setError(cause.message);
    }
  };

  return (
    <div className="space-y-5 text-stone-900">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h2 className="text-xl font-black">Contractor Production</h2>
        <p className="text-sm text-stone-600">Issued materials, accepted and rejected output by size, approval and payment</p>
        </div>
        {!(data.contractors || []).length && !(data.contractJobs || []).length &&
          <button type="button" className={button} onClick={() => run(() => factoryStore.loadContractorDemoData(), 'Contractor demo records loaded.')}>
            Load Contractor Demo
          </button>}
      </header>
      {error && <p role="alert" className="rounded-lg bg-rose-100 p-3 text-sm text-rose-800">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <form className="space-y-3 rounded-xl bg-white p-4 shadow" onSubmit={(event) => {
          event.preventDefault();
          run(() => {
            factoryStore.addContractor(contractor);
            setContractor({ name: '', phone: '', ratePerSheet: '' });
          }, 'Contractor added.');
        }}>
          <h3 className="font-bold">Add Contractor</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            <input required className={field} placeholder="Name" value={contractor.name} onChange={(e) => setContractor({ ...contractor, name: e.target.value })} />
            <input required className={field} inputMode="numeric" placeholder="10-digit mobile" value={contractor.phone} onChange={(e) => setContractor({ ...contractor, phone: e.target.value })} />
            <input required className={field} type="number" min="0" step="0.01" placeholder="Rate / sheet (₹)" value={contractor.ratePerSheet} onChange={(e) => setContractor({ ...contractor, ratePerSheet: e.target.value })} />
          </div>
          <button className={button}>Save Contractor</button>
        </form>

        <div className="space-y-3 rounded-xl bg-white p-4 shadow">
          <h3 className="font-bold">Issue Raw Materials</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={field} value={issue.contractorId} onChange={(e) => setIssue({ ...issue, contractorId: e.target.value })}>
              <option value="">Select contractor</option>
              {(data.contractors || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <input className={field} type="date" value={issue.date} onChange={(e) => setIssue({ ...issue, date: e.target.value })} />
            <select className={field} value={issue.rawId} onChange={(e) => setIssue({ ...issue, rawId: e.target.value })}>
              <option value="">Select raw material</option>
              {data.rawMaterials.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.stockQty} {item.unit}</option>)}
            </select>
            <input className={field} type="number" min="0.01" step="0.01" placeholder="Issue quantity" value={issue.qty} onChange={(e) => setIssue({ ...issue, qty: e.target.value })} />
          </div>
          <button type="button" className={button} onClick={() => run(() => {
            if (!issue.rawId || Number(issue.qty) <= 0) throw new Error('Select a material and quantity.');
            setMaterials([...materials, { rawId: issue.rawId, qty: Number(issue.qty) }]);
            setIssue({ ...issue, rawId: '', qty: '' });
          }, 'Material added to the issue list.')}>Add Material</button>
          <ul className="text-sm">{materials.map((item, index) => <li key={index}>{data.rawMaterials.find((raw) => raw.id === item.rawId)?.name} · {item.qty} <button type="button" className="text-rose-700" onClick={() => setMaterials(materials.filter((_, position) => position !== index))}>Remove</button></li>)}</ul>
          <input className={field + ' w-full'} placeholder="Job description" value={issue.note} onChange={(e) => setIssue({ ...issue, note: e.target.value })} />
          <button type="button" className={button} onClick={() => run(() => {
            factoryStore.issueContractJob({ ...issue, materials });
            setMaterials([]);
          }, 'Materials issued and stock updated.')}>Create Job and Issue Materials</button>
        </div>
      </div>

      <div className="space-y-3 rounded-xl bg-white p-4 shadow">
        <h3 className="font-bold">Receive Accepted and Rejected Goods by Size</h3>
        <select className={field + ' w-full'} value={receipt.jobId} onChange={(e) => {
          setReceipt({ jobId: e.target.value, productId: '', goodQty: '', rejectedQty: '' });
          setOutputs([]);
          setReturns({});
          setWaste({});
        }}>
          <option value="">Select issued job</option>
          {(data.contractJobs || []).filter((job) => job.status === 'ISSUED').map((job) =>
            <option key={job.id} value={job.id}>{job.number} · {job.contractorName}</option>)}
        </select>
        {selectedJob && <>
          <div className="grid gap-2 sm:grid-cols-4">
            <select className={field} value={receipt.productId} onChange={(e) => setReceipt({ ...receipt, productId: e.target.value })}>
              <option value="">Product / size</option>
              {data.finishedProducts.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sizeId}</option>)}
            </select>
            <input className={field} type="number" min="0" step="1" placeholder="Accepted sheets" value={receipt.goodQty} onChange={(e) => setReceipt({ ...receipt, goodQty: e.target.value })} />
            <input className={field} type="number" min="0" step="1" placeholder="Rejected sheets" value={receipt.rejectedQty} onChange={(e) => setReceipt({ ...receipt, rejectedQty: e.target.value })} />
            <button type="button" className={button} onClick={() => run(() => {
              if (!receipt.productId || Number(receipt.goodQty || 0) + Number(receipt.rejectedQty || 0) <= 0) throw new Error('Select a product and output quantity.');
              setOutputs([...outputs, { productId: receipt.productId, goodQty: Number(receipt.goodQty || 0), rejectedQty: Number(receipt.rejectedQty || 0) }]);
              setReceipt({ ...receipt, productId: '', goodQty: '', rejectedQty: '' });
            }, 'Product and size added.')}>Add Size</button>
          </div>
          <ul className="text-sm">{outputs.map((item, index) => <li key={index}>{data.finishedProducts.find((product) => product.id === item.productId)?.name} · Accepted {item.goodQty} · Rejected {item.rejectedQty}</li>)}</ul>
          <div className="grid gap-2 sm:grid-cols-2">
            {selectedJob.materials.map((item) => <div key={item.rawId} className="rounded-lg border p-2 text-sm">
              <strong>{item.name}</strong> · Issued {item.qty} {item.unit}
              <div className="mt-2 flex gap-2">
                <input className={field + ' w-1/2'} type="number" min="0" step="0.01" placeholder="Unused material returned" value={returns[item.rawId] || ''} onChange={(e) => setReturns({ ...returns, [item.rawId]: e.target.value })} />
                <input className={field + ' w-1/2'} type="number" min="0" step="0.01" placeholder="Waste" value={waste[item.rawId] || ''} onChange={(e) => setWaste({ ...waste, [item.rawId]: e.target.value })} />
              </div>
            </div>)}
          </div>
          <button type="button" className={button} onClick={() => run(() => {
            factoryStore.receiveContractJob({
              jobId: selectedJob.id, outputs,
              rawReturns: selectedJob.materials.map((item) => ({ rawId: item.rawId, qty: Number(returns[item.rawId] || 0) })),
              rawWaste: selectedJob.materials.map((item) => ({ rawId: item.rawId, qty: Number(waste[item.rawId] || 0) })),
            });
            setReceipt({ jobId: '', productId: '', goodQty: '', rejectedQty: '' });
            setOutputs([]);
          }, 'Goods received. Approve after quality inspection.')}>Record Receipt</button>
        </>}
      </div>

      <div className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h3 className="font-bold">Jobs and Contractor Ledger</h3>
        {(data.contractJobs || []).map((job) => <div key={job.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{job.number} · {job.contractorName} · {job.status}</strong>
            <span>Contractor charge {fmtINR(job.charge || 0)} · Balance {fmtINR((job.charge || 0) - (job.paidAmount || 0))}</span>
          </div>
          <p className="text-stone-600">Issued {job.date} · {job.materials.length} {job.materials.length === 1 ? 'material' : 'materials'} · Estimated issue value {fmtINR(job.materials.reduce((sum, item) => sum + item.qty * item.unitCost, 0))}</p>
          <details className="mt-2 rounded-lg bg-stone-50 p-3">
            <summary className="cursor-pointer font-semibold">View material issue and job details</summary>
            {job.note && <p className="mt-2">Work: {job.note}</p>}
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead><tr className="border-b"><th className="py-2">Issued material</th><th>Quantity</th><th>Unit rate</th><th>Issue value</th><th>Returned</th><th>Consumed</th><th>Waste</th></tr></thead>
                <tbody>{job.materials.map((item) => {
                  const account = job.rawReturns?.find((line) => line.rawId === item.rawId);
                  return <tr key={item.rawId} className="border-b border-stone-200">
                    <td className="py-2">{item.name}</td><td>{item.qty} {item.unit}</td><td>{fmtINR(item.unitCost || 0)}</td>
                    <td>{fmtINR(item.qty * (item.unitCost || 0))}</td>
                    <td>{account ? `${account.returnedQty} ${item.unit}` : 'Pending'}</td>
                    <td>{account ? `${account.usedQty} ${item.unit}` : 'Pending'}</td>
                    <td>{account ? `${account.wasteQty} ${item.unit}` : 'Pending'}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            {!!job.outputs?.length && <p className="mt-2">Finished goods: {job.outputs.map((item) => `${item.name} (${item.sizeId}) Accepted ${item.goodQty}, Rejected ${item.rejectedQty}`).join(' · ')}</p>}
          </details>
          {job.status === 'RECEIVED' && <button className={button} onClick={() => run(() => factoryStore.approveContractJob(job.id), 'Approved goods added to finished stock.')}>Approve after Inspection</button>}
          {job.status === 'APPROVED' && <div className="mt-2 flex gap-2">
            <input className={field} type="number" min="0.01" step="0.01" placeholder="Payment amount" value={payment[job.id] || ''} onChange={(e) => setPayment({ ...payment, [job.id]: e.target.value })} />
            <button className={button} onClick={() => run(() => {
              factoryStore.payContractor({ jobId: job.id, amount: Number(payment[job.id]) });
              setPayment({ ...payment, [job.id]: '' });
            }, 'Contractor payment recorded.')}>Record Payment</button>
          </div>}
        </div>)}
      </div>

      <section className="space-y-3 rounded-xl bg-white p-4 shadow">
        <h3 className="font-bold">Rejected Goods & Rework Register</h3>
        <p className="text-xs text-stone-600">Classify each rejected size as scrap or rework. Only recovered sheets enter saleable stock after rework is closed.</p>
        <div className="grid gap-2 sm:grid-cols-4">
          <select className={field} value={quality.target} onChange={(event) => setQuality({ ...quality, target: event.target.value })} aria-label="Rejected job and product">
            <option value="">Select rejected output</option>
            {(data.contractJobs || []).filter((job) => ['APPROVED', 'SETTLED'].includes(job.status)).flatMap((job) =>
              job.outputs.filter((output) => output.rejectedQty > 0).map((output) => {
                const classified = (data.qualityDispositions || []).filter((item) => item.jobId === job.id && item.productId === output.productId).reduce((sum, item) => sum + item.qty, 0);
                return <option key={`${job.id}:${output.productId}`} value={`${job.id}:${output.productId}`} disabled={classified >= output.rejectedQty}>
                  {job.number} · {output.name} ({output.sizeId}) · {output.rejectedQty - classified} unclassified
                </option>;
              }))}
          </select>
          <input className={field} type="number" min="1" step="1" placeholder="Rejected sheets" value={quality.qty} onChange={(event) => setQuality({ ...quality, qty: event.target.value })} />
          <select className={field} value={quality.outcome} onChange={(event) => setQuality({ ...quality, outcome: event.target.value })}><option value="REWORK">Send to rework</option><option value="SCRAP">Scrap</option></select>
          <input className={field} placeholder="Quality reason *" value={quality.reason} onChange={(event) => setQuality({ ...quality, reason: event.target.value })} />
        </div>
        <button type="button" className={button} onClick={() => run(() => {
          const [jobId, productId] = quality.target.split(':');
          factoryStore.classifyRejectedGoods({ jobId, productId, qty: Number(quality.qty), outcome: quality.outcome, reason: quality.reason });
          setQuality({ target: '', qty: '', outcome: 'REWORK', reason: '' });
        }, 'Rejected goods classified.')}>Record Quality Decision</button>
        {(data.qualityDispositions || []).map((record) => {
          const job = data.contractJobs.find((item) => item.id === record.jobId);
          const product = data.finishedProducts.find((item) => item.id === record.productId);
          const draft = rework[record.id] || { recoveredQty: '', scrapQty: '', additionalCost: '', note: '' };
          return <div key={record.id} className="rounded-lg border p-3 text-sm">
            <strong>{job?.number} · {product?.name} · {record.qty} sheets · {record.outcome} · {record.status}</strong>
            <p className="text-stone-600">{record.date} · {record.reason}</p>
            {record.status === 'CLOSED' && record.outcome === 'REWORK' && <p>Recovered {record.recoveredQty} · Scrapped {record.scrapQty} · Extra rework cost {fmtINR(record.additionalCost)}</p>}
            {record.status === 'OPEN' && <div className="mt-2 space-y-2">
              <div className="grid gap-2 sm:grid-cols-4">
                <input className={field} type="number" min="0" step="1" placeholder="Recovered sheets" value={draft.recoveredQty} onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, recoveredQty: event.target.value } })} />
                <input className={field} type="number" min="0" step="1" placeholder="Scrapped sheets" value={draft.scrapQty} onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, scrapQty: event.target.value } })} />
                <input className={field} type="number" min="0" step="0.01" placeholder="Extra cost ₹" value={draft.additionalCost} onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, additionalCost: event.target.value } })} />
                <input className={field} placeholder="Completion note" value={draft.note} onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, note: event.target.value } })} />
              </div>
              <button type="button" className={button} onClick={() => run(() => factoryStore.completeRework({ dispositionId: record.id, ...draft }), 'Rework closed and recovered stock updated.')}>Close Rework</button>
            </div>}
          </div>;
        })}
      </section>
    </div>
  );
}
