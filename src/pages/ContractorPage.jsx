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
      <header>
        <h2 className="text-xl font-black">ठेकेदार उत्पादन</h2>
        <p className="text-sm text-stone-600">जारी माल, आकारवार तैयार और रिजेक्ट माल, मंजूरी और भुगतान</p>
      </header>
      {error && <p role="alert" className="rounded-lg bg-rose-100 p-3 text-sm text-rose-800">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <form className="space-y-3 rounded-xl bg-white p-4 shadow" onSubmit={(event) => {
          event.preventDefault();
          run(() => {
            factoryStore.addContractor(contractor);
            setContractor({ name: '', phone: '', ratePerSheet: '' });
          }, 'ठेकेदार जोड़ा गया।');
        }}>
          <h3 className="font-bold">ठेकेदार जोड़ें</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            <input required className={field} placeholder="नाम" value={contractor.name} onChange={(e) => setContractor({ ...contractor, name: e.target.value })} />
            <input required className={field} inputMode="numeric" placeholder="10 अंकों का मोबाइल" value={contractor.phone} onChange={(e) => setContractor({ ...contractor, phone: e.target.value })} />
            <input required className={field} type="number" min="0" step="0.01" placeholder="दर प्रति अच्छी शीट" value={contractor.ratePerSheet} onChange={(e) => setContractor({ ...contractor, ratePerSheet: e.target.value })} />
          </div>
          <button className={button}>ठेकेदार सेव करें</button>
        </form>

        <div className="space-y-3 rounded-xl bg-white p-4 shadow">
          <h3 className="font-bold">कच्चा माल जारी करें</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={field} value={issue.contractorId} onChange={(e) => setIssue({ ...issue, contractorId: e.target.value })}>
              <option value="">ठेकेदार चुनें</option>
              {(data.contractors || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <input className={field} type="date" value={issue.date} onChange={(e) => setIssue({ ...issue, date: e.target.value })} />
            <select className={field} value={issue.rawId} onChange={(e) => setIssue({ ...issue, rawId: e.target.value })}>
              <option value="">कच्चा माल चुनें</option>
              {data.rawMaterials.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.stockQty} {item.unit}</option>)}
            </select>
            <input className={field} type="number" min="0.01" step="0.01" placeholder="जारी मात्रा" value={issue.qty} onChange={(e) => setIssue({ ...issue, qty: e.target.value })} />
          </div>
          <button type="button" className={button} onClick={() => run(() => {
            if (!issue.rawId || Number(issue.qty) <= 0) throw new Error('कच्चा माल और मात्रा चुनें।');
            setMaterials([...materials, { rawId: issue.rawId, qty: Number(issue.qty) }]);
            setIssue({ ...issue, rawId: '', qty: '' });
          }, 'माल सूची में जोड़ा गया।')}>माल जोड़ें</button>
          <ul className="text-sm">{materials.map((item, index) => <li key={index}>{data.rawMaterials.find((raw) => raw.id === item.rawId)?.name} · {item.qty} <button type="button" className="text-rose-700" onClick={() => setMaterials(materials.filter((_, position) => position !== index))}>हटाएँ</button></li>)}</ul>
          <input className={field + ' w-full'} placeholder="काम का विवरण" value={issue.note} onChange={(e) => setIssue({ ...issue, note: e.target.value })} />
          <button type="button" className={button} onClick={() => run(() => {
            factoryStore.issueContractJob({ ...issue, materials });
            setMaterials([]);
          }, 'माल जारी हुआ और स्टॉक अपडेट हुआ।')}>जॉब और माल जारी करें</button>
        </div>
      </div>

      <div className="space-y-3 rounded-xl bg-white p-4 shadow">
        <h3 className="font-bold">आकारवार तैयार और रिजेक्ट माल प्राप्त करें</h3>
        <select className={field + ' w-full'} value={receipt.jobId} onChange={(e) => {
          setReceipt({ jobId: e.target.value, productId: '', goodQty: '', rejectedQty: '' });
          setOutputs([]);
          setReturns({});
          setWaste({});
        }}>
          <option value="">जारी जॉब चुनें</option>
          {(data.contractJobs || []).filter((job) => job.status === 'ISSUED').map((job) =>
            <option key={job.id} value={job.id}>{job.number} · {job.contractorName}</option>)}
        </select>
        {selectedJob && <>
          <div className="grid gap-2 sm:grid-cols-4">
            <select className={field} value={receipt.productId} onChange={(e) => setReceipt({ ...receipt, productId: e.target.value })}>
              <option value="">उत्पाद / आकार</option>
              {data.finishedProducts.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sizeId}</option>)}
            </select>
            <input className={field} type="number" min="0" step="1" placeholder="अच्छी शीट" value={receipt.goodQty} onChange={(e) => setReceipt({ ...receipt, goodQty: e.target.value })} />
            <input className={field} type="number" min="0" step="1" placeholder="रिजेक्ट शीट" value={receipt.rejectedQty} onChange={(e) => setReceipt({ ...receipt, rejectedQty: e.target.value })} />
            <button type="button" className={button} onClick={() => run(() => {
              if (!receipt.productId || Number(receipt.goodQty || 0) + Number(receipt.rejectedQty || 0) <= 0) throw new Error('उत्पाद और तैयार मात्रा चुनें।');
              setOutputs([...outputs, { productId: receipt.productId, goodQty: Number(receipt.goodQty || 0), rejectedQty: Number(receipt.rejectedQty || 0) }]);
              setReceipt({ ...receipt, productId: '', goodQty: '', rejectedQty: '' });
            }, 'आकारवार माल जोड़ा गया।')}>आकार जोड़ें</button>
          </div>
          <ul className="text-sm">{outputs.map((item, index) => <li key={index}>{data.finishedProducts.find((product) => product.id === item.productId)?.name} · अच्छी {item.goodQty} · रिजेक्ट {item.rejectedQty}</li>)}</ul>
          <div className="grid gap-2 sm:grid-cols-2">
            {selectedJob.materials.map((item) => <div key={item.rawId} className="rounded-lg border p-2 text-sm">
              <strong>{item.name}</strong> · जारी {item.qty} {item.unit}
              <div className="mt-2 flex gap-2">
                <input className={field + ' w-1/2'} type="number" min="0" step="0.01" placeholder="बचा माल वापस" value={returns[item.rawId] || ''} onChange={(e) => setReturns({ ...returns, [item.rawId]: e.target.value })} />
                <input className={field + ' w-1/2'} type="number" min="0" step="0.01" placeholder="बर्बादी" value={waste[item.rawId] || ''} onChange={(e) => setWaste({ ...waste, [item.rawId]: e.target.value })} />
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
          }, 'माल प्राप्त हुआ। गुणवत्ता जाँच के बाद मंजूर करें।')}>प्राप्ति दर्ज करें</button>
        </>}
      </div>

      <div className="space-y-2 rounded-xl bg-white p-4 shadow">
        <h3 className="font-bold">जॉब और ठेकेदार का हिसाब</h3>
        {(data.contractJobs || []).map((job) => <div key={job.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong>{job.number} · {job.contractorName} · {job.status}</strong>
            <span>ठेकेदार देय {fmtINR(job.charge || 0)} · बाकी {fmtINR((job.charge || 0) - (job.paidAmount || 0))}</span>
          </div>
          <p>जारी {job.materials.map((item) => `${item.name} ${item.qty} ${item.unit}`).join(', ')}</p>
          {!!job.outputs?.length && <p>प्राप्त {job.outputs.map((item) => `${item.name} (${item.sizeId}) अच्छी ${item.goodQty}, रिजेक्ट ${item.rejectedQty}`).join(' · ')}</p>}
          {!!job.rawReturns?.length && <p>माल का हिसाब {job.rawReturns.map((item) => `${job.materials.find((material) => material.rawId === item.rawId)?.name} उपयोग ${item.usedQty}, वापसी ${item.returnedQty}, बर्बादी ${item.wasteQty}`).join(' · ')}</p>}
          {job.status === 'RECEIVED' && <button className={button} onClick={() => run(() => factoryStore.approveContractJob(job.id), 'जाँचा हुआ माल तैयार स्टॉक में जोड़ा गया।')}>जाँचकर मंजूर करें</button>}
          {job.status === 'APPROVED' && <div className="mt-2 flex gap-2">
            <input className={field} type="number" min="0.01" step="0.01" placeholder="भुगतान राशि" value={payment[job.id] || ''} onChange={(e) => setPayment({ ...payment, [job.id]: e.target.value })} />
            <button className={button} onClick={() => run(() => {
              factoryStore.payContractor({ jobId: job.id, amount: Number(payment[job.id]) });
              setPayment({ ...payment, [job.id]: '' });
            }, 'ठेकेदार भुगतान दर्ज हुआ।')}>भुगतान दर्ज करें</button>
          </div>}
        </div>)}
      </div>
    </div>
  );
}
