import { JobLedger, JobRates, JobBalance, Mode } from '../components/Operations.jsx';
import { contractorSettlement } from '../utils/handover.js';
import { contractorAccountSummary, undriedReceiptQty } from '../utils/workforceAudit.js';
import React, { useState } from 'react';
import { Hammer, Wallet, AlertTriangle, CheckCircle2, Lock } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { fmtINR, round2, todayISO } from '../utils/plywoodMath';

export default function ContractorPage({ data, theme = {}, activeRole = 'OWNER', showToast }) {
  const [step, setStep] = useState('give'); // 'give' | 'receive' | 'hisab'
  const [used, setUsed] = useState({}),
    [lines, setLines] = useState([]),
    [costs, setCosts] = useState([]),
    [modes, setModes] = useState({});
  const t = {
    cardBg: theme.cardBg || 'bg-white border border-stone-200 shadow-sm',
    inputBg: theme.inputBg || 'border border-stone-300 bg-white text-stone-900',
    subtleBg: theme.subtleBg || 'bg-stone-50',
    tableHead: theme.tableHead || 'bg-stone-100 text-stone-700',
    tableRowHover: theme.tableRowHover || 'hover:bg-stone-50',
    divideCls: theme.divideCls || 'divide-stone-200',
    textMain: theme.textMain || 'text-stone-900',
    textSoft: theme.textSoft || 'text-stone-700',
    textMuted: theme.textMuted || 'text-stone-500',
  };
  const field = `rounded-xl px-3 py-2 text-xs ${t.inputBg}`;
  const button = 'rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer transition';

  const [error, setError] = useState('');
  const errorRef = React.useRef(null);
  React.useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const [issueError, setIssueError] = useState('');
  const [contractor, setContractor] = useState({ name: '', phone: '', ratePerSheet: '' });
  const [issue, setIssue] = useState({ contractorId: '', rawId: '', qty: '', date: todayISO(), note: '' });
  const [materials, setMaterials] = useState([]);
  const [drying, setDrying] = useState({ lotId: '', dryQty: '', workerHours: '', note: '' });
  const [press, setPress] = useState({ machine: '', start: '', end: '', cycles: '', productId: '', goodQty: '', rejectedQty: '', productionReference: '', duplicateReviewReason: '' });
  const [ownerReview, setOwnerReview] = useState({});
  const receipts = data.purchaseBills || [];
  const lotLabel = (lot) => `${lot.purchaseDetails?.lotReference || lot.grnNumber} · ${lot.rawName}`;
  const [receipt, setReceipt] = useState({ jobId: '', productId: '', goodQty: '', rejectedQty: '' });
  const [outputs, setOutputs] = useState([]);
  const [returns, setReturns] = useState({});
  const [waste, setWaste] = useState({});
  const [payment, setPayment] = useState({});
  const [allocation, setAllocation] = useState({});
  const [adj, setAdj] = useState({ contractorId: '', jobId: '', type: 'ADVANCE', amount: '', mode: 'Cash', note: '' });
  const [quality, setQuality] = useState({ target: '', qty: '', outcome: 'REWORK', reason: '' });
  const [rework, setRework] = useState({});
  const selectedJob = (data.contractJobs || []).find((job) => job.id === receipt.jobId);

  const pressOverlap = factoryStore.contractPressReview?.(press) || [];
  const availableDryingQty = (lot) => undriedReceiptQty(data, lot);

  const run = (action, message, report = setError) => {
    try {
      action();
      setError('');
      setIssueError('');
      showToast(message);
    } catch (cause) {
      report(cause.message);
    }
  };

  const issuedCount = (data.contractJobs || []).filter((j) => j.status === 'ISSUED').length;
  const openHisabCount = (data.contractJobs || []).filter((j) => ['RECEIVED', 'APPROVED'].includes(j.status)).length;

  return (
    <div className="space-y-4">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
            <Hammer className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-black truncate ${t.textMain}`}>Contractors</h2>
            <p className={`text-[11px] truncate ${t.textMuted}`}>
              Dry/sort material, give to contractor, receive ready goods, and settle hisab.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-amber-950/10 border border-amber-500/20 overflow-x-auto scrollbar-none shrink-0">
          {[
            { id: 'give', label: '1. Dry & Give Material' },
            { id: 'receive', label: `2. Receive Ready${issuedCount ? ` (${issuedCount})` : ''}` },
            { id: 'hisab', label: `3. Hisab & Pay${openHisabCount ? ` (${openHisabCount})` : ''}` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStep(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition ${
                step === tab.id ? 'bg-amber-600 text-white shadow' : `${t.textSoft} hover:bg-amber-500/10`
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>
      {error && (
        <p role="alert" tabIndex={-1} ref={errorRef} className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
          {error}
        </p>
      )}
      {step === 'give' && (
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <details className={`rounded-2xl p-4 ${t.cardBg}`} open={!(data.contractors || []).length}>
            <summary className={`cursor-pointer text-xs font-black uppercase tracking-wider ${t.textMain}`}>
              + Add Contractor ({(data.contractors || []).length} saved)
            </summary>
            <form
              className="mt-3 space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                run(() => {
                  factoryStore.addContractor(contractor);
                  setContractor({ name: '', phone: '', ratePerSheet: '' });
                }, 'Contractor added.');
              }}
            >
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                aria-label="Name"
                required
                className={field}
                placeholder="Name"
                value={contractor.name}
                onChange={(e) => setContractor({ ...contractor, name: e.target.value })}
              />
              <input
                aria-label="Contractor mobile number"
                required
                className={field}
                type="tel"
                placeholder="10-digit mobile"
                value={contractor.phone}
                onChange={(e) => setContractor({ ...contractor, phone: e.target.value })}
              />
              <input
                aria-label="Rate / sheet (₹)"
                required
                className={field}
                type="number"
                min="0"
                step="0.01"
                placeholder="Rate / sheet (₹)"
                value={contractor.ratePerSheet}
                onChange={(e) => setContractor({ ...contractor, ratePerSheet: e.target.value })}
              />
            </div>
            <button className={button}>Save Contractor</button>
          </form>
          </details>

          <div className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
            <h3 className={`text-xs font-black uppercase tracking-wider ${t.textMain}`}>Give Raw Material to Contractor</h3>
            <details className={`rounded-xl border border-stone-200/70 p-2.5 text-xs ${t.subtleBg}`}>
              <summary className={`cursor-pointer font-bold ${t.textSoft}`}>Optional: Dry / Sort Material (Own Labour) before giving</summary>
              <form
                className="mt-2 grid gap-2 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => {
                    factoryStore.recordLotDrying(drying);
                    setDrying({ lotId: '', dryQty: '', workerHours: '', note: '' });
                  }, 'Drying recorded and usable balance updated.');
                }}
              >
                <select
                  required
                  aria-label="Purchase receipt lot"
                  className={field}
                  value={drying.lotId}
                  onChange={(e) => setDrying({ ...drying, lotId: e.target.value })}
                >
                  <option value="">Choose receipt lot</option>
                  {receipts
                    .filter((lot) => !lot.drying && availableDryingQty(lot) > 0)
                    .map((lot) => (
                      <option value={lot.id} key={lot.id}>
                        {lotLabel(lot)} · {availableDryingQty(lot)} {lot.unit} available
                      </option>
                    ))}
                </select>
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Usable dry quantity"
                  max={drying.lotId ? availableDryingQty(receipts.find((l) => l.id === drying.lotId) || {}) : undefined}
                  placeholder="Usable quantity (same unit)"
                  className={field}
                  value={drying.dryQty}
                  onChange={(e) => setDrying({ ...drying, dryQty: e.target.value })}
                />
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  aria-label="Factory worker hours"
                  placeholder="Factory worker hours"
                  className={field}
                  value={drying.workerHours}
                  onChange={(e) => setDrying({ ...drying, workerHours: e.target.value })}
                />
                <input
                  aria-label="Drying note"
                  placeholder="Drying or loss notes"
                  className={field}
                  value={drying.note}
                  onChange={(e) => setDrying({ ...drying, note: e.target.value })}
                />
                <button className={button}>Record drying</button>
                <p className={`col-span-full text-[11px] ${t.textMuted}`}>Returned material is excluded. Drying loss is recorded as inventory loss, not a second cash expense.</p>
                {receipts.filter((lot) => lot.drying).map((lot) => (
                  <p key={lot.id} className={`col-span-full text-[11px] ${t.textSoft}`}>
                    {lotLabel(lot)}: dry {lot.drying.dryQty} {lot.unit} · loss {lot.drying.lossQty || 0} {lot.unit} · {lot.drying.lossCost == null ? 'Historical loss value not recorded' : `Inventory loss value ${fmtINR(lot.drying.lossCost)}`}
                  </p>
                ))}
              </form>
            </details>
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                aria-label="Select contractor"
                className={field}
                value={issue.contractorId}
                onChange={(e) => setIssue({ ...issue, contractorId: e.target.value })}
              >
                <option value="">Select contractor</option>
                {(data.contractors || []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <input aria-label="Date" className={field} type="date" value={issue.date} onChange={(e) => setIssue({ ...issue, date: e.target.value })} />
              <select
                aria-label="Select raw material"
                className={field}
                value={issue.rawId}
                onChange={(e) => setIssue({ ...issue, rawId: e.target.value, lotId: '' })}
              >
                <option value="">Select raw material</option>
                {data.rawMaterials.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.stockQty} {item.unit}
                  </option>
                ))}
              </select>
              <input
                aria-label="Issue quantity"
                className={field}
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Issue quantity"
                value={issue.qty}
                onChange={(e) => setIssue({ ...issue, qty: e.target.value })}
              />
            </div>
            <details className={`rounded-xl border border-stone-200/70 p-2 text-xs ${t.subtleBg}`}>
              <summary className={`cursor-pointer font-bold ${t.textSoft}`}>More options (Dried lot, Work type, Cost split)</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <select aria-label="Drying lot" className={field} value={issue.lotId || ''} onChange={(e) => setIssue({ ...issue, lotId: e.target.value })}>
                  <option value="">General raw stock</option>
                  {receipts
                    .filter((lot) => lot.rawId === issue.rawId && lot.drying?.remainingQty > 0)
                    .map((lot) => (
                      <option key={lot.id} value={lot.id}>
                        {lotLabel(lot)} · {lot.drying.remainingQty} {lot.unit} dry
                      </option>
                    ))}
                </select>
                <select aria-label="Work type" className={field} value={issue.process || 'AUTO'} onChange={(e) => setIssue({ ...issue, process: e.target.value })}>
                  <option value="AUTO">Auto (Direct)</option>
                  <option value="DIRECT">Direct contractor</option>
                  <option value="PRESS">Own press (optional)</option>
                </select>
                <select aria-label="Split cost by" className={field} value={issue.costBasis || 'AREA'} onChange={(e) => setIssue({ ...issue, costBasis: e.target.value })}>
                  <option value="AREA">Split by Sq.Ft</option>
                  <option value="PIECE">Split by sheets</option>
                </select>
              </div>
            </details>
            <button
              type="button"
              className={button}
              onClick={() =>
                run(() => {
                  if (!issue.rawId || Number(issue.qty) <= 0) throw new Error('Select a material and quantity.');
                  setMaterials([...materials, { rawId: issue.rawId, qty: Number(issue.qty), lotId: issue.lotId }]);
                  setIssue({ ...issue, rawId: '', qty: '', lotId: '' });
                }, 'Material added to the issue list.')
              }
            >
              Add Material
            </button>
            <ul className="text-sm">
              {materials.map((item, index) => (
                <li key={index}>
                  {data.rawMaterials.find((raw) => raw.id === item.rawId)?.name} · {item.qty}{' '}
                  <button type="button" className="text-rose-700" onClick={() => setMaterials(materials.filter((_, position) => position !== index))}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <input
              aria-label="Job description"
              className={field + ' w-full'}
              placeholder="Job description"
              value={issue.note}
              onChange={(e) => setIssue({ ...issue, note: e.target.value })}
            />
            {issueError && (
              <p role="alert" className="rounded-lg bg-rose-100 p-2 text-xs font-semibold text-rose-800">
                {issueError}
              </p>
            )}
            <button
              type="button"
              className={button}
              onClick={() =>
                run(
                  () => {
                    factoryStore.issueContractJob({ ...issue, materials });
                    setMaterials([]);
                    setStep('receive');
                  },
                  'Materials issued and stock updated.',
                  setIssueError
                )
              }
            >
              Give Material to Contractor
            </button>
          </div>
        </div>
      </div>
      )}

      {step === 'receive' && (
        <div className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
          <h3 className={`text-xs font-black uppercase tracking-wider ${t.textMain}`}>Receive Ready, Rejected &amp; Waste Goods</h3>
          {!issuedCount && (
            <p className={`text-xs rounded-xl p-3 ${t.subtleBg} ${t.textMuted}`}>
              No pending contractor jobs right now. Give material in step 1 first.
            </p>
          )}
          <select
            aria-label="Select issued job"
            className={field + ' w-full'}
            value={receipt.jobId}
            onChange={(e) => {
              setReceipt({ jobId: e.target.value, productId: '', goodQty: '', rejectedQty: '' });
              setOutputs([]);
              setReturns({});
              setUsed({});
              setLines([]);
              setCosts([]);
              setWaste({});
            }}
          >
            <option value="">Select issued job</option>
            {(data.contractJobs || [])
              .filter((job) => job.status === 'ISSUED')
              .map((job) => (
                <option key={job.id} value={job.id}>
                  {job.number} · {job.contractorName}
                </option>
              ))}
          </select>
          {selectedJob && (
            <>
              {selectedJob.workflow === 'SAME_SITE' ? (
                <>
                  <form
                    className="grid gap-2 sm:grid-cols-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run(() => {
                        factoryStore.recordContractPressRun({ ...press, jobId: selectedJob.id });
                        setPress({ machine: press.machine, start: '', end: '', cycles: '', productId: '', goodQty: '', rejectedQty: '', productionReference: '', duplicateReviewReason: '' });
                      }, 'Press run recorded. Stock posts only after QC.');
                    }}
                  >
                    <strong className="col-span-full">Press run · {selectedJob.number}</strong>
                    <input
                      required
                      aria-label="Press machine"
                      className={field}
                      placeholder="Machine"
                      value={press.machine}
                      onChange={(e) => setPress({ ...press, machine: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                    />
                    {['start', 'end'].map((key) => (
                      <input
                        key={key}
                        required
                        aria-label={`Run ${key}`}
                        type="datetime-local"
                        className={field}
                        value={press[key]}
                        onChange={(e) => setPress({ ...press, [key]: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                      />
                    ))}
                    <select
                      required
                      aria-label="Press product"
                      className={field}
                      value={press.productId}
                      onChange={(e) => setPress({ ...press, productId: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                    >
                      <option value="">Product / size / thickness</option>
                      {data.finishedProducts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.sizeId} · {item.thickness}
                        </option>
                      ))}
                    </select>
                    {[
                      ['cycles', 'Cycles'],
                      ['goodQty', 'Good units'],
                      ['rejectedQty', 'Rejected units'],
                    ].map(([key, label]) => (
                      <input
                        key={key}
                        aria-label={label}
                        required={key === 'cycles'}
                        className={field}
                        type="number"
                        step="1"
                        min={key === 'cycles' ? 1 : 0}
                        placeholder={label}
                        value={press[key]}
                        onChange={(e) => setPress({ ...press, [key]: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                      />
                    ))}
                    {pressOverlap.length > 0 && (
                      <div className="col-span-full space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                        <p role="alert" className="font-semibold">Possible double count: {pressOverlap.join(' ')} If this is the same work do not record it again.</p>
                        <input required className={field} aria-label="Separate production reference" placeholder="Distinct batch / lot / shift reference" value={press.productionReference} onChange={(e) => setPress({ ...press, productionReference: e.target.value })} />
                        <input required className={field} aria-label="Duplicate review reason" placeholder="Explain how this work is separate" value={press.duplicateReviewReason} onChange={(e) => setPress({ ...press, duplicateReviewReason: e.target.value })} />
                      </div>
                    )}
                    <button className={button}>Record press run</button>
                  </form>
                  <ul className="text-xs">
                    {(selectedJob.pressRuns || []).map((run) => (
                      <li key={run.id}>
                        {run.machine} · {run.start.replace('T', ' ')} to {run.end.replace('T', ' ')} · {run.cycles} cycles · {run.sizeId} / {run.thickness} ·
                        Good {run.goodQty} · Reject {run.rejectedQty}
                        {run.productionReference && <span> · Ref {run.productionReference}</span>}
                        {run.duplicateReview?.reason && <span> · Reviewed: {run.duplicateReview.reason}</span>}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <select
                      aria-label="Product / size"
                      className={field}
                      value={receipt.productId}
                      onChange={(e) => setReceipt({ ...receipt, productId: e.target.value })}
                    >
                      <option value="">Product / size</option>
                      {data.finishedProducts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} · {item.sizeId}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Accepted sheets"
                      className={field}
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Accepted sheets"
                      value={receipt.goodQty}
                      onChange={(e) => setReceipt({ ...receipt, goodQty: e.target.value })}
                    />
                    <input
                      aria-label="Rejected sheets"
                      className={field}
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Rejected sheets"
                      value={receipt.rejectedQty}
                      onChange={(e) => setReceipt({ ...receipt, rejectedQty: e.target.value })}
                    />
                    <button
                      type="button"
                      className={button}
                      onClick={() =>
                        run(() => {
                          if (!receipt.productId || Number(receipt.goodQty || 0) + Number(receipt.rejectedQty || 0) <= 0)
                            throw new Error('Select a product and output quantity.');
                          setOutputs([
                            ...outputs,
                            {
                              productId: receipt.productId,
                              goodQty: Number(receipt.goodQty || 0),
                              rejectedQty: Number(receipt.rejectedQty || 0),
                            },
                          ]);
                          setReceipt({ ...receipt, productId: '', goodQty: '', rejectedQty: '' });
                        }, 'Product and size added.')
                      }
                    >
                      Add Size
                    </button>
                  </div>
                  <ul className="text-sm">
                    {outputs.map((item, index) => (
                      <li key={index}>
                        {data.finishedProducts.find((product) => product.id === item.productId)?.name} · Accepted {item.goodQty} · Rejected {item.rejectedQty}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                {selectedJob.materials.map((item) => (
                  <div key={item.rawId} className={`rounded-xl p-2.5 text-xs ${t.subtleBg}`}>
                    <strong className={t.textMain}>{item.name}</strong>{' '}
                    <span className={t.textMuted}>
                      · Issued {item.qty} {item.unit}
                    </span>
                    <label className="block mt-2">
                      Material used{' '}
                      <input
                        className={field + ' w-full'}
                        type="number"
                        min="0"
                        step=".01"
                        placeholder="Used · enter 0 if none"
                        value={used[item.rawId] ?? ''}
                        onChange={(e) => setUsed({ ...used, [item.rawId]: e.target.value })}
                      />
                    </label>
                    <p className="font-semibold py-1">
                      Left with contractor · {round2(item.qty - Number(returns[item.rawId] || 0) - Number(waste[item.rawId] || 0) - Number(used[item.rawId] || 0))}{' '}
                      {item.unit}
                    </p>
                    <div className="flex gap-2">
                      <input
                        aria-label="Unused returned"
                        className={field + ' w-1/2'}
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Unused returned"
                        value={returns[item.rawId] || ''}
                        onChange={(e) => setReturns({ ...returns, [item.rawId]: e.target.value })}
                      />
                      <input
                        aria-label="Waste"
                        className={field + ' w-1/2'}
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Waste"
                        value={waste[item.rawId] || ''}
                        onChange={(e) => setWaste({ ...waste, [item.rawId]: e.target.value })}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <JobRates {...{ data, lines, setLines, costs, setCosts, field, selectedJob, outputs }} />
              <button
                type="button"
                className={button}
                onClick={() =>
                  run(() => {
                    factoryStore.receiveContractJob({
                      jobId: selectedJob.id,
                      outputs,
                      rawUsed: used,
                      rateLines: lines,
                      expenseIds: costs,
                      rawReturns: selectedJob.materials.map((item) => ({ rawId: item.rawId, qty: Number(returns[item.rawId] || 0) })),
                      rawWaste: selectedJob.materials.map((item) => ({ rawId: item.rawId, qty: Number(waste[item.rawId] || 0) })),
                    });
                    setReceipt({ jobId: '', productId: '', goodQty: '', rejectedQty: '' });
                    setOutputs([]);
                  }, 'Goods received. Approve after quality inspection.')
                }
              >
                Record Receipt
              </button>
            </>
          )}
        </div>
      )}

      {step === 'hisab' && (
      <div className="space-y-4">
      {/* Contractor Balance & Advance / Deduction Ledger */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
          <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${t.textMain}`}>
            <Wallet className="w-4 h-4 text-amber-600" /> Contractor Net Payable Summary
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {(data.contractors || []).map((c) => {
              const account = contractorAccountSummary(data, c);
              const netPayable = account.net;
              return (
                <div key={c.id} className={`rounded-xl p-3 text-xs ${t.subtleBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <strong className={t.textMain}>{c.name}</strong>
                    <span className="font-mono text-[10px] text-amber-700 font-bold">{fmtINR(c.ratePerSheet)}/sh</span>
                  </div>
                  <div className={`text-[10px] ${t.textMuted}`}>📞 {c.phone}</div>
                  <div className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
                    <span className={t.textSoft}>Approved work: {fmtINR(account.approved)}</span>
                    <span className="text-emerald-700 font-semibold">Payments: {fmtINR(account.paid)}</span>
                    <span className="text-rose-600 font-semibold">Advances: {fmtINR(account.advances)}</span>
                    <span className="text-rose-600 font-semibold">Deductions: {fmtINR(account.deductions)}</span>
                    {account.openingDifference !== 0 && <span className={t.textMuted}>Opening / prior balance: {fmtINR(account.openingDifference)}</span>}
                    {account.unallocated > 0 && <span className={t.textMuted}>Unallocated: {fmtINR(account.unallocated)}</span>}
                  </div>
                  <div className={`mt-1 text-sm font-black font-mono ${netPayable > 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                    {netPayable < 0 ? 'Credit / advance balance' : 'Net payable'}: {fmtINR(Math.abs(netPayable))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
          <h3 className={`text-xs font-black uppercase tracking-wider ${t.textMain}`}>Advance &amp; Deduction Ledger</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              aria-label="Select contractor"
              className={field}
              value={adj.contractorId}
              onChange={(e) => setAdj({ ...adj, contractorId: e.target.value, jobId: '' })}
            >
              <option value="">Select contractor</option>
              {(data.contractors || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select aria-label="Contract adjustment type" className={field} value={adj.type} onChange={(e) => setAdj({ ...adj, type: e.target.value })}>
              <option value="ADVANCE">Cash / UPI Advance</option>
              <option value="DEDUCTION">Penalty / Shortage Deduction</option>
            </select>
            <select className={field} aria-label="Apply adjustment to job" value={adj.jobId} onChange={(e) => setAdj({ ...adj, jobId: e.target.value })}>
              <option value="">Unallocated advance / deduction</option>
              {(data.contractJobs || [])
                .filter((job) => job.contractorId === adj.contractorId && job.status === 'APPROVED')
                .map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.number} · {fmtINR(contractorSettlement(data, job).net)} due
                  </option>
                ))}
            </select>
            <input
              aria-label="Amount (₹)"
              className={field}
              type="number"
              min="0.01"
              step="0.01"
              placeholder="Amount (₹)"
              value={adj.amount}
              onChange={(e) => setAdj({ ...adj, amount: e.target.value })}
            />
            <Mode className={field} value={adj.mode} onChange={(e) => setAdj({ ...adj, mode: e.target.value })} />
            <input
              aria-label="Note (e.g. weekly advance / shortage)"
              className={field}
              placeholder="Note (e.g. weekly advance / shortage)"
              value={adj.note}
              onChange={(e) => setAdj({ ...adj, note: e.target.value })}
            />
          </div>
          <button
            type="button"
            className={button}
            onClick={() =>
              run(() => {
                factoryStore.recordContractorAdjustment({
                  contractorId: adj.contractorId,
                  jobId: adj.jobId,
                  type: adj.type,
                  amount: Number(adj.amount),
                  mode: adj.mode,
                  note: adj.note,
                });
                setAdj({ contractorId: '', jobId: '', type: 'ADVANCE', amount: '', mode: 'Cash', note: '' });
              }, 'Contractor advance / deduction recorded.')
            }
          >
            Record Advance / Deduction
          </button>
          <div className={`max-h-32 overflow-y-auto divide-y ${t.divideCls} text-xs`}>
            {(data.contractorAdvances || []).map((entry) => {
              const c = (data.contractors || []).find((x) => x.id === entry.contractorId);
              return (
                <div key={entry.id} className="py-1.5 flex items-center justify-between gap-2">
                  <div>
                    <span className={`font-bold ${t.textMain}`}>{c?.name || 'Contractor'}</span>
                    <span
                      className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-black ${entry.type === 'ADVANCE' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'}`}
                    >
                      {entry.type}
                    </span>
                    <span className={`ml-1.5 ${t.textMuted}`}>
                      · {(data.contractJobs || []).find((job) => job.id === entry.jobId)?.number || 'Unallocated'}
                    </span>
                    {!entry.jobId && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        <select
                          className={field}
                          aria-label="Allocate an existing adjustment to a job"
                          value={allocation[entry.id] || ''}
                          onChange={(event) => setAllocation({ ...allocation, [entry.id]: event.target.value })}
                        >
                          <option value="">Select approved job</option>
                          {(data.contractJobs || [])
                            .filter(
                              (job) =>
                                job.contractorId === entry.contractorId && job.status === 'APPROVED' && contractorSettlement(data, job).net >= entry.amount
                            )
                            .map((job) => (
                              <option key={job.id} value={job.id}>
                                {job.number}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          className={button}
                          disabled={!allocation[entry.id]}
                          onClick={() =>
                            run(
                              () => factoryStore.allocateContractorAdjustment({ adjustmentId: entry.id, jobId: allocation[entry.id] }),
                              'Adjustment allocated.'
                            )
                          }
                        >
                          Allocate
                        </button>
                      </div>
                    )}
                    {entry.note && <span className={`ml-1.5 ${t.textMuted}`}>· {entry.note}</span>}
                  </div>
                  <span className="font-mono font-bold text-rose-600">{fmtINR(entry.amount)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className={`space-y-3 rounded-2xl p-4 ${t.cardBg}`}>
        <h3 className={`text-xs font-black uppercase tracking-wider ${t.textMain}`}>Jobs and Contractor Ledger</h3>
        {(data.contractJobs || []).map((job) => {
          const settlement = contractorSettlement(data, job);
          const totalIssued = job.materials.reduce((s, m) => s + Number(m.qty || 0) * Number(m.unitCost || 0), 0);
          const totalWaste = (job.rawReturns || []).reduce(
            (s, r) => s + Number(r.wasteQty || 0) * Number(job.materials.find((m) => m.rawId === r.rawId)?.unitCost || 0),
            0
          );
          const wastePct = totalIssued > 0 ? round2((totalWaste / totalIssued) * 100) : 0;
          const productionWarnings = job.status === 'RECEIVED' ? (factoryStore.contractJobReview?.(job.id) || []) : [];
          return (
            <div key={job.id} className={`rounded-xl border border-stone-200/70 p-3.5 text-xs ${t.subtleBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className={`text-sm ${t.textMain}`}>
                    {job.number} · {job.contractorName}
                  </strong>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      job.status === 'SETTLED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : job.status === 'APPROVED'
                          ? 'bg-indigo-100 text-indigo-800'
                          : job.status === 'RECEIVED'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-sky-100 text-sky-800'
                    }`}
                  >
                    {job.status}
                  </span>
                  {!!job.rawReturns?.length && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${wastePct > 5 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}
                    >
                      {wastePct > 5 ? <AlertTriangle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                      Waste by value {wastePct}%
                    </span>
                  )}
                </div>
                <span className={`font-mono font-bold ${t.textMain}`}>
                  Charge {fmtINR(job.charge || 0)} · Net balance {fmtINR(settlement.net)}
                </span>
              </div>
              <p className={`mt-1 ${t.textMuted}`}>
                Issued {job.date} · {job.materials.length} {job.materials.length === 1 ? 'material' : 'materials'} · Estimated issue value{' '}
                {fmtINR(job.materials.reduce((sum, item) => sum + item.qty * item.unitCost, 0))}
              </p>
              <details className={`mt-2 rounded-xl p-3 ${t.cardBg}`}>
                <summary className={`cursor-pointer font-bold ${t.textMain}`}>View material issue, reconciliation &amp; job details</summary>
                {job.note && <p className={`mt-2 ${t.textSoft}`}>Work: {job.note}</p>}
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className={t.tableHead}>
                      <tr>
                        <th className="px-2 py-2">Issued material</th>
                        <th className="px-2 py-2">Quantity</th>
                        <th className="px-2 py-2">Unit rate</th>
                        <th className="px-2 py-2">Issue value</th>
                        <th className="px-2 py-2">Returned</th>
                        <th className="px-2 py-2">Consumed</th>
                        <th className="px-2 py-2">Waste</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${t.divideCls}`}>
                      {job.materials.map((item) => {
                        const account = job.rawReturns?.find((line) => line.rawId === item.rawId);
                        return (
                          <tr key={item.rawId} className={t.tableRowHover}>
                            <td className={`px-2 py-2 font-semibold ${t.textMain}`}>{item.name}</td>
                            <td>
                              {item.qty} {item.unit}
                            </td>
                            <td>{fmtINR(item.unitCost || 0)}</td>
                            <td>{fmtINR(item.qty * (item.unitCost || 0))}</td>
                            <td>{account ? `${account.returnedQty} ${item.unit}` : 'Pending'}</td>
                            <td>{account ? `${account.usedQty} ${item.unit}` : 'Pending'}</td>
                            <td>{account ? `${account.wasteQty} ${item.unit}` : 'Pending'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!!job.outputs?.length && (
                  <p className={`mt-2 font-semibold ${t.textSoft}`}>
                    Finished goods:{' '}
                    {job.outputs.map((item) => `${item.name} (${item.sizeId}) Accepted ${item.goodQty}, Rejected ${item.rejectedQty}`).join(' · ')}
                  </p>
                )}
              </details>
              {job.productionReview?.warnings?.length > 0 && (
                <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                  <strong>Production review</strong>
                  <ul className="list-disc pl-4">{job.productionReview.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
                  <p>{job.productionReview.reason ? `Confirmed: ${job.productionReview.reason}` : 'Owner review pending'}</p>
                </div>
              )}
              {job.status === 'RECEIVED' && (
                <>
                  {productionWarnings.length > 0 && (
                    <div className="mt-2 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                      <strong>Owner confirmation required before adding stock</strong>
                      <ul className="list-disc pl-4">{productionWarnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
                      <p>Confirm actual material use against the job and product size. No estimated consumption ratio is assumed.</p>
                      {activeRole === 'OWNER' && (
                        <input aria-label={job.number + ' production review reason'} className={field + ' w-full'} placeholder="Record checked material and owner confirmation" value={ownerReview[job.id] || ''} onChange={(e) => setOwnerReview({ ...ownerReview, [job.id]: e.target.value })} />
                      )}
                      {activeRole !== 'OWNER' && <p>Ask the owner to complete this review.</p>}
                    </div>
                  )}
                  <button
                    className={`${button} mt-2 disabled:opacity-50 disabled:cursor-not-allowed`}
                    disabled={productionWarnings.length > 0 && (activeRole !== 'OWNER' || !ownerReview[job.id]?.trim())}
                    onClick={() => run(() => factoryStore.approveContractJob(job.id, { reviewReason: ownerReview[job.id] || '' }), 'Approved goods added to finished stock.')}
                  >
                    Approve &amp; Add to Stock
                  </button>
                </>
              )}
              <JobBalance {...{ job, field, button, run }} />
              {job.status === 'APPROVED' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Mode className={field} value={modes[job.id] || 'Bank'} onChange={(e) => setModes({ ...modes, [job.id]: e.target.value })} />
                  <input
                    aria-label={job.number + ' payment'}
                    className={field}
                    type="number"
                    min="0.01"
                    max={settlement.payable}
                    disabled={settlement.payable <= 0}
                    step="0.01"
                    placeholder={'Up to ' + fmtINR(settlement.payable)}
                    value={payment[job.id] || ''}
                    onChange={(e) => setPayment({ ...payment, [job.id]: e.target.value })}
                  />
                  <button
                    className={button}
                    disabled={settlement.payable <= 0}
                    onClick={() =>
                      run(() => {
                        factoryStore.payContractor({ jobId: job.id, mode: modes[job.id] || 'Bank', amount: Number(payment[job.id]) });
                        setPayment({ ...payment, [job.id]: '' });
                      }, 'Contractor payment approved & recorded.')
                    }
                  >
                    Approve &amp; Pay
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <details className={`rounded-2xl p-4 ${t.cardBg}`}>
        <summary className={`cursor-pointer text-xs font-black uppercase tracking-wider ${t.textMain}`}>
          Rejected Sheets &amp; Rework (Optional)
        </summary>
        <div className="mt-3 space-y-3">
        <p className={`text-xs ${t.textMuted}`}>
          Classify each rejected size as scrap or rework. Only recovered sheets enter saleable stock after rework is closed.
        </p>
        <div className="grid grid-cols-1 min-w-0 gap-2 sm:grid-cols-4">
          <select
            className={field}
            value={quality.target}
            onChange={(event) => setQuality({ ...quality, target: event.target.value })}
            aria-label="Rejected job and product"
          >
            <option value="">Select rejected output</option>
            {(data.contractJobs || [])
              .filter((job) => ['APPROVED', 'SETTLED'].includes(job.status))
              .flatMap((job) =>
                job.outputs
                  .filter((output) => output.rejectedQty > 0)
                  .map((output) => {
                    const classified = (data.qualityDispositions || [])
                      .filter((item) => item.jobId === job.id && item.productId === output.productId)
                      .reduce((sum, item) => sum + item.qty, 0);
                    return (
                      <option key={`${job.id}:${output.productId}`} value={`${job.id}:${output.productId}`} disabled={classified >= output.rejectedQty}>
                        {job.number} · {output.name} ({output.sizeId}) · {output.rejectedQty - classified} unclassified
                      </option>
                    );
                  })
              )}
          </select>
          <input
            aria-label="Rejected sheets"
            className={field}
            type="number"
            min="1"
            step="1"
            placeholder="Rejected sheets"
            value={quality.qty}
            onChange={(event) => setQuality({ ...quality, qty: event.target.value })}
          />
          <select
            aria-label="Reject decision"
            className={field}
            value={quality.outcome}
            onChange={(event) => setQuality({ ...quality, outcome: event.target.value })}
          >
            <option value="REWORK">Send to rework</option>
            <option value="SCRAP">Scrap</option>
          </select>
          <input
            aria-label="Quality reason *"
            className={field}
            placeholder="Quality reason *"
            value={quality.reason}
            onChange={(event) => setQuality({ ...quality, reason: event.target.value })}
          />
        </div>
        <button
          type="button"
          className={button}
          onClick={() =>
            run(() => {
              const [jobId, productId] = quality.target.split(':');
              factoryStore.classifyRejectedGoods({
                jobId,
                productId,
                qty: Number(quality.qty),
                outcome: quality.outcome,
                reason: quality.reason,
              });
              setQuality({ target: '', qty: '', outcome: 'REWORK', reason: '' });
            }, 'Rejected goods classified.')
          }
        >
          Record Quality Decision
        </button>
        {(data.qualityDispositions || []).map((record) => {
          const job = data.contractJobs.find((item) => item.id === record.jobId);
          const product = data.finishedProducts.find((item) => item.id === record.productId);
          const draft = rework[record.id] || { recoveredQty: '', scrapQty: '', additionalCost: '', note: '' };
          return (
            <div key={record.id} className="rounded-lg border p-3 text-sm">
              <strong>
                {job?.number} · {product?.name} · {record.qty} sheets · {record.outcome} · {record.status}
              </strong>
              <p className="text-stone-600">
                {record.date} · {record.reason}
              </p>
              {record.status === 'CLOSED' && record.outcome === 'REWORK' && (
                <p>
                  Recovered {record.recoveredQty} · Scrapped {record.scrapQty} · Extra rework cost {fmtINR(record.additionalCost)}
                </p>
              )}
              {record.status === 'OPEN' && (
                <div className="mt-2 space-y-2">
                  <div className="grid gap-2 sm:grid-cols-4">
                    <input
                      aria-label="Recovered sheets"
                      className={field}
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Recovered sheets"
                      value={draft.recoveredQty}
                      onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, recoveredQty: event.target.value } })}
                    />
                    <input
                      aria-label="Scrapped sheets"
                      className={field}
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Scrapped sheets"
                      value={draft.scrapQty}
                      onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, scrapQty: event.target.value } })}
                    />
                    <input
                      aria-label="Extra cost ₹"
                      className={field}
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Extra cost ₹"
                      value={draft.additionalCost}
                      onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, additionalCost: event.target.value } })}
                    />
                    <input
                      aria-label="Completion note"
                      className={field}
                      placeholder="Completion note"
                      value={draft.note}
                      onChange={(event) => setRework({ ...rework, [record.id]: { ...draft, note: event.target.value } })}
                    />
                  </div>
                  <button
                    type="button"
                    className={button}
                    onClick={() => run(() => factoryStore.completeRework({ dispositionId: record.id, ...draft }), 'Rework closed and recovered stock updated.')}
                  >
                    Close Rework
                  </button>
                </div>
              )}
            </div>
          );
        })}
        </div>
      </details>

      <details className={`rounded-2xl p-4 ${t.cardBg}`}>
        <summary className={`cursor-pointer text-xs font-black uppercase tracking-wider ${t.textMain}`}>
          View Full Material Custody &amp; Job History
        </summary>
        <div className="mt-3">
          <JobLedger data={data} theme={theme} showToast={showToast} />
        </div>
      </details>
      </div>
      )}
    </div>
  );
}
