import React, { useMemo, useState } from 'react';
import { Hammer, Plus, Send, PackageCheck, Wallet, Eye } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { JobLedger, JobRates, JobBalance, Mode } from '../components/Operations.jsx';
import { AppModal, DataCard, DataTable, Field, KpiRow, PageHeader, StatusBadge, TabBar, themeOf } from '../components/ErpUI.jsx';
import { MAX_PRESS_ROUNDS } from '../utils/pressUsage.js';
import { contractorSettlement } from '../utils/handover.js';
import { contractorAccountSummary, undriedReceiptQty } from '../utils/workforceAudit.js';
import { fmtINR, round2, todayISO } from '../utils/plywoodMath';

const statusTone = (status) =>
  status === 'SETTLED' ? 'emerald' : status === 'APPROVED' ? 'indigo' : status === 'RECEIVED' ? 'amber' : 'sky';

export default function ContractorPage({ controlledTab, onTabChange, data, theme, activeRole = 'OWNER', showToast }) {
  const t = themeOf(theme);
  const inputCls = `w-full px-3 py-2 rounded-xl text-xs ${t.inputBg}`;
  const btnPrimary = 'px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap';
  const btnGreen = 'px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap';
  const btnSubtle = `px-3 py-2 rounded-xl text-xs font-bold cursor-pointer transition whitespace-nowrap ${t.subtleBg} ${t.textSoft}`;

  const [localTab, setLocalTab] = useState('contractors');
  const tab = controlledTab || localTab;
  const setTab = onTabChange || setLocalTab; // 'dry' | 'contractors' | 'receive' | 'hisab' | 'rework'
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // 'dry' | 'addContractor' | 'issue' | 'receive' | 'adj' | 'jobDetail' | 'pay' | 'rework'
  const [modalError, setModalError] = useState('');

  // Forms
  const [drying, setDrying] = useState({ lotId: '', dryQty: '', workerHours: '', note: '' });
  const [contractorForm, setContractorForm] = useState({ name: '', phone: '', ratePerSheet: '' });
  const [issue, setIssue] = useState({ contractorId: '', rawId: '', lotId: '', qty: '', date: todayISO(), note: '', costBasis: 'AREA' });
  const [materials, setMaterials] = useState([]);

  const [activeJob, setActiveJob] = useState(null);
  const [outputDraft, setOutputDraft] = useState({ productId: '', goodQty: '', rejectedQty: '' });
  const [outputs, setOutputs] = useState([]);
  const [pressUsageRounds, setPressUsageRounds] = useState([]);
  const [used, setUsed] = useState({});
  const [returns, setReturns] = useState({});
  const [waste, setWaste] = useState({});
  const [lines, setLines] = useState([]);
  const [costs, setCosts] = useState([]);

  const [adj, setAdj] = useState({ contractorId: '', jobId: '', type: 'ADVANCE', amount: '', mode: 'Cash', note: '' });
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('Bank');
  const [ownerReview, setOwnerReview] = useState('');

  const [quality, setQuality] = useState({ target: '', qty: '', outcome: 'REWORK', reason: '' });
  const [reworkDraft, setReworkDraft] = useState({});
  const [allocations, setAllocations] = useState({});

  const receipts = data.purchaseBills || [];
  const contractors = data.contractors || [];
  const jobs = data.contractJobs || [];
  const rawList = data.rawMaterials || [];
  const products = data.finishedProducts || [];
  const advances = data.contractorAdvances || [];
  const dispositions = data.qualityDispositions || [];

  const availableDryQty = (lot) => undriedReceiptQty(data, lot);
  const lotLabel = (lot) => `${lot.purchaseDetails?.lotReference || lot.grnNumber} · ${lot.rawName}`;

  const undriedLots = receipts.filter((l) => !l.drying && availableDryQty(l) > 0);
  const driedLots = receipts.filter((l) => l.drying);
  const issuedJobs = jobs.filter((j) => j.status === 'ISSUED');
  const hisabJobs = jobs.filter((j) => ['RECEIVED', 'APPROVED', 'SETTLED'].includes(j.status));
  const pendingApprovalCount = jobs.filter((j) => j.status === 'RECEIVED').length;
  const totalNetPayable = round2(contractors.reduce((s, c) => s + Math.max(0, contractorAccountSummary(data, c).net), 0));

  const q = search.trim().toLowerCase();
  const closeModal = () => {
    setModal(null);
    setModalError('');
    setActiveJob(null);
  };

  // Openers
  const openDry = (lot = null) => {
    setModalError('');
    setDrying({ lotId: lot?.id || undriedLots[0]?.id || '', dryQty: '', workerHours: '', note: '' });
    setModal('dry');
  };
  const openIssue = (c = null) => {
    setModalError('');
    setIssue({ contractorId: c?.id || contractors[0]?.id || '', rawId: '', lotId: '', qty: '', date: todayISO(), note: '', costBasis: 'AREA' });
    setMaterials([]);
    setModal('issue');
  };
  const openReceive = (job) => {
    setModalError('');
    setActiveJob(job);
    setOutputDraft({ productId: '', goodQty: '', rejectedQty: '' });
    setOutputs([]);
    setPressUsageRounds([]);
    setUsed({});
    setReturns({});
    setWaste({});
    setLines([]);
    setCosts([]);
    setModal('receive');
  };
  const openJobDetail = (job) => {
    setModalError('');
    setActiveJob(job);
    setOwnerReview('');
    setModal('jobDetail');
  };
  const openPay = (job) => {
    setModalError('');
    setActiveJob(job);
    setPayAmount(String(contractorSettlement(data, job).payable));
    setPayMode('Bank');
    setModal('pay');
  };

  // Submitters
  const submitDry = (e) => {
    e.preventDefault();
    try {
      factoryStore.recordLotDrying(drying);
      closeModal();
      showToast('Drying recorded and usable balance updated.');
    } catch (err) {
      setModalError(err.message);
    }
  };
  const submitAddContractor = (e) => {
    e.preventDefault();
    try {
      factoryStore.addContractor(contractorForm);
      setContractorForm({ name: '', phone: '', ratePerSheet: '' });
      closeModal();
      showToast('Contractor added.');
    } catch (err) {
      setModalError(err.message);
    }
  };
  const addMaterialLine = () => {
    if (!issue.rawId || Number(issue.qty) <= 0) return setModalError('Select a raw material and quantity.');
    setModalError('');
    setMaterials([...materials, { rawId: issue.rawId, qty: Number(issue.qty), lotId: issue.lotId }]);
    setIssue({ ...issue, rawId: '', lotId: '', qty: '' });
  };
  const submitIssue = (e) => {
    e.preventDefault();
    try {
      factoryStore.issueContractJob({ ...issue, process: 'DIRECT', materials });
      closeModal();
      setTab('receive');
      showToast('Material issued to contractor.');
    } catch (err) {
      setModalError(err.message);
    }
  };
  const submitReceive = (e) => {
    e.preventDefault();
    if (!activeJob) return;
    try {
      factoryStore.receiveContractJob({
        jobId: activeJob.id,
        outputs,
        pressUsageRounds,
        rawUsed: used,
        rateLines: lines,
        expenseIds: costs,
        rawReturns: activeJob.materials.map((m) => ({ rawId: m.rawId, qty: Number(returns[m.rawId] || 0) })),
        rawWaste: activeJob.materials.map((m) => ({ rawId: m.rawId, qty: Number(waste[m.rawId] || 0) })),
      });
      closeModal();
      setTab('hisab');
      showToast('Ready goods received. Approve to add to Godown Stock.');
    } catch (err) {
      setModalError(err.message);
    }
  };
  const submitPay = (e) => {
    e.preventDefault();
    if (!activeJob) return;
    try {
      factoryStore.payContractor({ jobId: activeJob.id, mode: payMode, amount: Number(payAmount) });
      closeModal();
      showToast('Contractor payment recorded.');
    } catch (err) {
      setModalError(err.message);
    }
  };
  const submitAdj = (e) => {
    e.preventDefault();
    try {
      factoryStore.recordContractorAdjustment({
        contractorId: adj.contractorId,
        jobId: adj.jobId,
        type: adj.type,
        amount: Number(adj.amount),
        mode: adj.mode,
        note: adj.note,
      });
      setAdj({ contractorId: '', jobId: '', type: 'ADVANCE', amount: '', mode: 'Cash', note: '' });
      closeModal();
      showToast('Advance / deduction saved.');
    } catch (err) {
      setModalError(err.message);
    }
  };
  const submitQuality = (e) => {
    e.preventDefault();
    try {
      const [jobId, productId] = quality.target.split(':');
      factoryStore.classifyRejectedGoods({ jobId, productId, qty: Number(quality.qty), outcome: quality.outcome, reason: quality.reason });
      setQuality({ target: '', qty: '', outcome: 'REWORK', reason: '' });
      closeModal();
      showToast('Rejected goods classified.');
    } catch (err) {
      setModalError(err.message);
    }
  };

  const filteredContractors = useMemo(
    () => contractors.filter((c) => !q || [c.name, c.phone].join(' ').toLowerCase().includes(q)),
    [contractors, q]
  );
  const filteredIssued = useMemo(
    () => issuedJobs.filter((j) => !q || [j.number, j.contractorName, j.note].join(' ').toLowerCase().includes(q)),
    [issuedJobs, q]
  );
  const filteredHisab = useMemo(
    () => hisabJobs.filter((j) => !q || [j.number, j.contractorName, j.status].join(' ').toLowerCase().includes(q)),
    [hisabJobs, q]
  );

  const activeWarnings = activeJob && activeJob.status === 'RECEIVED' ? factoryStore.contractJobReview?.(activeJob.id) || [] : [];

  return (
    <div className="space-y-4 animate-enter">
      <PageHeader
        icon={Hammer}
        iconCls="bg-amber-100 text-amber-800"
        title="Contractors & Drying"
        subtitle="Dry with own staff, give raw material, receive ready/waste goods, and settle hisab."
        theme={theme}
        actions={
          <>
            <button type="button" onClick={() => openIssue()} className={btnPrimary}>
              <Send className="w-3.5 h-3.5" /> Give Material
            </button>
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setAdj({ contractorId: contractors[0]?.id || '', jobId: '', type: 'ADVANCE', amount: '', mode: 'Cash', note: '' });
                setModal('adj');
              }}
              className={btnSubtle}
            >
              + Advance / Deduction
            </button>
          </>
        }
      />
      <TabBar
        wrap
        theme={theme}
        active={tab}
        onChange={(next) => {
          setTab(next);
          setSearch('');
        }}
        accentCls="bg-amber-600 text-white shadow-sm"
        items={[
          { id: 'dry', label: '1. Drying / Sorting', count: undriedLots.length },
          { id: 'contractors', label: '2. Contractors', count: contractors.length },
          { id: 'receive', label: '3. Receive Ready', count: issuedJobs.length },
          { id: 'hisab', label: '4. Hisab & Pay', count: pendingApprovalCount || hisabJobs.length },
          { id: 'rework', label: 'Rework & Ledger', count: dispositions.filter((d) => d.status === 'OPEN').length || undefined },
        ]}
      />

      <KpiRow
        theme={theme}
        items={[
          { label: 'Undried Lots', value: undriedLots.length, hint: `${driedLots.length} dried lots`, tone: 'teal' },
          { label: 'Pending Jobs', value: issuedJobs.length, hint: 'With contractors now', tone: issuedJobs.length ? 'amber' : 'sky' },
          { label: 'Awaiting Approval', value: pendingApprovalCount, hint: 'Check before Godown Stock', tone: pendingApprovalCount ? 'indigo' : 'emerald' },
          { label: 'Total Net Payable', value: fmtINR(totalNetPayable), hint: `${contractors.length} contractors`, tone: totalNetPayable > 0 ? 'orange' : 'emerald', valueCls: totalNetPayable > 0 ? 'text-orange-600' : 'text-emerald-600' },
        ]}
      />

      {/* TAB 1: DRYING / SORTING */}
      {tab === 'dry' && (
        <div className="space-y-4">
          <DataCard
            theme={theme}
            title="Raw Lots Ready for Drying / Sorting (Own Staff — Optional)"
            subtitle="Use only when your own workers dry raw lots. If contractor dries it themselves, skip straight to 2. Contractors → Give Raw."
            toolbar={
              <button type="button" onClick={() => openDry()} disabled={!undriedLots.length} className={`${btnPrimary} disabled:opacity-50`}>
                <Plus className="w-3.5 h-3.5" /> Record Drying
              </button>
            }
          >
            <DataTable
              theme={theme}
              minWidth="min-w-[600px]"
              emptyText="No undried purchase lots available right now."
              headers={[
                { label: 'Lot / GRN' },
                { label: 'Date' },
                { label: 'Material' },
                { label: 'Available Qty', align: 'right' },
                { label: 'Action', align: 'right' },
              ]}
              rows={undriedLots.map((lot) => (
                <tr key={lot.id} className={t.tableRowHover}>
                  <td className="px-3.5 py-2.5 font-mono font-black text-teal-700">{lot.grnNumber}</td>
                  <td className={`px-3.5 py-2.5 ${t.textMuted}`}>{lot.date}</td>
                  <td className="px-3.5 py-2.5 font-bold">{lot.rawName}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums">
                    {availableDryQty(lot)} {lot.unit}
                  </td>
                  <td className="px-3.5 py-2.5 text-right">
                    <button type="button" onClick={() => openDry(lot)} className={btnGreen}>
                      Record Drying
                    </button>
                  </td>
                </tr>
              ))}
            />
          </DataCard>

          <DataCard theme={theme} title="Completed Drying Lots" subtitle="Loss is tracked as inventory shrinkage (not a second cash expense).">
            <DataTable
              theme={theme}
              minWidth="min-w-[640px]"
              emptyText="No completed drying records yet."
              headers={[
                { label: 'Lot / Material' },
                { label: 'Dry Qty', align: 'right' },
                { label: 'Remaining', align: 'right' },
                { label: 'Own Hrs', align: 'right' },
                { label: 'Loss % & Value', align: 'right' },
              ]}
              rows={driedLots.map((lot) => {
                const total = Number(lot.drying.dryQty || 0) + Number(lot.drying.lossQty || 0);
                const pct = total > 0 ? round2((Number(lot.drying.lossQty || 0) / total) * 100) : 0;
                return (
                  <tr key={lot.id} className={t.tableRowHover}>
                    <td className="px-3.5 py-2.5 font-bold">{lotLabel(lot)}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{lot.drying.dryQty} {lot.unit}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{lot.drying.remainingQty} {lot.unit}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{lot.drying.workerHours || 0}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      <StatusBadge tone={pct > 8 ? 'rose' : 'emerald'}>
                        {lot.drying.lossQty || 0} ({pct}%){lot.drying.lossCost != null ? ` · ${fmtINR(lot.drying.lossCost)}` : ''}
                      </StatusBadge>
                    </td>
                  </tr>
                );
              })}
            />
          </DataCard>
        </div>
      )}

      {/* TAB 2: CONTRACTORS */}
      {tab === 'contractors' && (
        <DataCard
          theme={theme}
          title="Contractors & Balances"
          subtitle={data.settings?.trackContractorInternals ? 'Internal tracking toggle is ON.' : 'Only contractor output & hisab tracked (not internal workers).'}
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search contractor, phone..."
          toolbar={
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setContractorForm({ name: '', phone: '', ratePerSheet: '' });
                setModal('addContractor');
              }}
              className={btnPrimary}
            >
              <Plus className="w-3.5 h-3.5" /> Add Contractor
            </button>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[740px]"
            emptyText="No contractors added yet. Click Add Contractor."
            headers={[
              { label: 'Contractor' },
              { label: 'Rate / Sheet', align: 'right' },
              { label: 'Approved Work', align: 'right' },
              { label: 'Paid', align: 'right' },
              { label: 'Adv / Ded', align: 'right' },
              { label: 'Net Payable', align: 'right' },
              { label: 'Action', align: 'right' },
            ]}
            rows={filteredContractors.map((c) => {
              const acc = contractorAccountSummary(data, c);
              return (
                <tr key={c.id} className={t.tableRowHover}>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <div className="font-black">{c.name}</div>
                    <div className={`text-[10px] font-mono ${t.textMuted}`}>{c.phone}</div>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{fmtINR(c.ratePerSheet)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{fmtINR(acc.approved)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-emerald-700">{fmtINR(acc.paid)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-rose-600">{fmtINR(acc.advances + acc.deductions)}</td>
                  <td className={`px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${acc.net > 0 ? 'text-orange-600' : 'text-emerald-600'}`}>
                    {acc.net < 0 ? `Adv ${fmtINR(Math.abs(acc.net))}` : fmtINR(acc.net)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    <button type="button" onClick={() => openIssue(c)} className={btnGreen}>
                      <Send className="w-3 h-3" /> Give Material
                    </button>
                  </td>
                </tr>
              );
            })}
          />
        </DataCard>
      )}

      {/* TAB 3: RECEIVE READY */}
      {tab === 'receive' && (
        <DataCard
          theme={theme}
          title="Pending Jobs With Contractors"
          subtitle="Click Receive Ready to log finished sheets, rejects, waste, and returns."
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search job no, contractor..."
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[700px]"
            emptyText="No pending jobs right now. Give material from Contractors tab."
            headers={[
              { label: 'Job No / Date' },
              { label: 'Contractor' },
              { label: 'Materials Issued' },
              { label: 'Est. Issue Value', align: 'right' },
              { label: 'Action', align: 'right' },
            ]}
            rows={filteredIssued.map((job) => {
              const est = round2((job.materials || []).reduce((s, m) => s + Number(m.qty || 0) * Number(m.unitCost || 0), 0));
              return (
                <tr key={job.id} className={t.tableRowHover}>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <div className="font-mono font-black text-amber-700">{job.number}</div>
                    <div className={`text-[10px] ${t.textMuted}`}>{job.date}</div>
                  </td>
                  <td className="px-3.5 py-2.5 font-bold whitespace-nowrap">{job.contractorName}</td>
                  <td className="px-3.5 py-2.5 text-[11px]">
                    {(job.materials || []).map((m) => `${m.name}: ${m.qty} ${m.unit}`).join(' · ')}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums">{fmtINR(est)}</td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    <button type="button" onClick={() => openReceive(job)} className={btnGreen}>
                      <PackageCheck className="w-3.5 h-3.5" /> Receive Ready
                    </button>
                  </td>
                </tr>
              );
            })}
          />
        </DataCard>
      )}

      {/* TAB 4: HISAB & PAY */}
      {tab === 'hisab' && (
        <div className="space-y-4">
          <DataCard
            theme={theme}
            title="Jobs Hisab, QC Approval & Payouts"
            subtitle="Inspect received goods, approve into Godown Stock, and pay net contractor balance."
            search={search}
            onSearch={setSearch}
            searchPlaceholder="Search job no, contractor, status..."
          >
            <DataTable
              theme={theme}
              minWidth="min-w-[800px]"
              emptyText="No received or settled jobs yet."
              headers={[
                { label: 'Job / Date' },
                { label: 'Contractor' },
                { label: 'Output (OK / Rej)', align: 'right' },
                { label: 'Waste %', align: 'right' },
                { label: 'Charge / Net Due', align: 'right' },
                { label: 'Status', align: 'center' },
                { label: 'Actions', align: 'right' },
              ]}
              rows={filteredHisab.map((job) => {
                const st = contractorSettlement(data, job);
                const good = (job.outputs || []).reduce((s, o) => s + Number(o.goodQty || 0), 0);
                const rej = (job.outputs || []).reduce((s, o) => s + Number(o.rejectedQty || 0), 0);
                const totalIssued = (job.materials || []).reduce((s, m) => s + Number(m.qty || 0) * Number(m.unitCost || 0), 0);
                const totalWaste = (job.rawReturns || []).reduce(
                  (s, r) => s + Number(r.wasteQty || 0) * Number((job.materials || []).find((m) => m.rawId === r.rawId)?.unitCost || 0),
                  0
                );
                const wPct = totalIssued > 0 ? round2((totalWaste / totalIssued) * 100) : 0;
                return (
                  <tr key={job.id} className={t.tableRowHover}>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <div className="font-mono font-black">{job.number}</div>
                      <div className={`text-[10px] ${t.textMuted}`}>{job.receivedOn || job.date}</div>
                      {!!job.pressUsageRounds?.length && <div className={`text-[10px] ${t.textSoft}`}>Press rounds: {job.pressUsageRounds.length}</div>}
                    </td>
                    <td className="px-3.5 py-2.5 font-bold whitespace-nowrap">{job.contractorName}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className="text-emerald-700 font-bold">{good}</span> / <span className={rej > 0 ? 'text-rose-600 font-bold' : ''}>{rej}</span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      <StatusBadge tone={wPct > 5 ? 'rose' : 'emerald'}>{wPct}%</StatusBadge>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-bold">{fmtINR(job.charge || 0)}</div>
                      <div className={`text-[10px] ${st.payable > 0 ? 'text-orange-600 font-bold' : t.textMuted}`}>Due {fmtINR(st.payable)}</div>
                    </td>
                    <td className="px-3.5 py-2.5 text-center">
                      <StatusBadge tone={statusTone(job.status)}>{job.status}</StatusBadge>
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                      <button type="button" onClick={() => openJobDetail(job)} className="px-2 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                        <Eye className="w-3 h-3" /> {job.status === 'RECEIVED' ? 'Approve' : 'View'}
                      </button>
                      {job.status === 'APPROVED' && st.payable > 0 && (
                        <button type="button" onClick={() => openPay(job)} className={btnGreen}>
                          <Wallet className="w-3 h-3" /> Pay
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            />
          </DataCard>

          {advances.length > 0 && (
            <DataCard theme={theme} title="Advances & Deductions Ledger">
              <DataTable
                theme={theme}
                minWidth="min-w-[600px]"
                headers={[
                  { label: 'Contractor' },
                  { label: 'Type' },
                  { label: 'Linked Job / Allocate' },
                  { label: 'Note' },
                  { label: 'Amount', align: 'right' },
                ]}
                rows={advances.map((entry) => {
                  const c = contractors.find((x) => x.id === entry.contractorId);
                  const jobNo = jobs.find((j) => j.id === entry.jobId)?.number;
                  return (
                    <tr key={entry.id} className={t.tableRowHover}>
                      <td className="px-3.5 py-2 font-bold">{c?.name || 'Contractor'}</td>
                      <td className="px-3.5 py-2">
                        <StatusBadge tone={entry.type === 'ADVANCE' ? 'amber' : 'rose'}>{entry.type}</StatusBadge>
                      </td>
                      <td className="px-3.5 py-2">
                        {jobNo || (
                          <div className="flex items-center gap-1">
                            <select
                              className={`px-2 py-1 rounded-lg text-[11px] ${t.inputBg}`}
                              value={allocations[entry.id] || ''}
                              onChange={(e) => setAllocations({ ...allocations, [entry.id]: e.target.value })}
                            >
                              <option value="">Unallocated</option>
                              {jobs
                                .filter((j) => j.contractorId === entry.contractorId && j.status === 'APPROVED' && contractorSettlement(data, j).net >= entry.amount)
                                .map((j) => <option key={j.id} value={j.id}>{j.number}</option>)}
                            </select>
                            {allocations[entry.id] && (
                              <button
                                type="button"
                                className="px-2 py-1 rounded-lg bg-amber-600 text-white text-[10px] font-bold cursor-pointer"
                                onClick={() => {
                                  try {
                                    factoryStore.allocateContractorAdjustment({ adjustmentId: entry.id, jobId: allocations[entry.id] });
                                    showToast('Adjustment allocated.');
                                  } catch (err) {
                                    showToast(err.message, true);
                                  }
                                }}
                              >
                                Link
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className={`px-3.5 py-2 text-[11px] ${t.textMuted}`}>{entry.note || '—'}</td>
                      <td className="px-3.5 py-2 text-right font-mono font-bold text-rose-600">{fmtINR(entry.amount)}</td>
                    </tr>
                  );
                })}
              />
            </DataCard>
          )}
        </div>
      )}

      {/* TAB 5: REWORK & FULL HISTORY */}
      {tab === 'rework' && (
        <div className="space-y-4">
          <DataCard
            theme={theme}
            title="Rejected Sheets & Rework"
            subtitle="Only recovered sheets enter Godown Stock after rework closes."
            toolbar={
              <button type="button" onClick={() => { setModalError(''); setModal('rework'); }} className={btnPrimary}>
                <Plus className="w-3.5 h-3.5" /> Classify Rejected
              </button>
            }
          >
            <DataTable
              theme={theme}
              minWidth="min-w-[660px]"
              emptyText="No rejected classifications recorded."
              headers={[
                { label: 'Job / Product' },
                { label: 'Qty', align: 'right' },
                { label: 'Outcome' },
                { label: 'Reason' },
                { label: 'Action', align: 'right' },
              ]}
              rows={dispositions.map((rec) => {
                const draft = reworkDraft[rec.id] || { recoveredQty: '', scrapQty: '', additionalCost: '0', note: '' };
                const jNo = jobs.find((j) => j.id === rec.jobId)?.number || 'Job';
                return (
                  <tr key={rec.id} className={t.tableRowHover}>
                    <td className="px-3.5 py-2.5 font-bold">{jNo} · {rec.productName}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono">{rec.qty}</td>
                    <td className="px-3.5 py-2.5">
                      <StatusBadge tone={rec.status === 'OPEN' ? 'amber' : 'emerald'}>{rec.outcome} · {rec.status}</StatusBadge>
                    </td>
                    <td className={`px-3.5 py-2.5 text-[11px] ${t.textMuted}`}>{rec.reason || '—'}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      {rec.status === 'OPEN' ? (
                        <div className="flex flex-wrap justify-end gap-1">
                          <input type="number" min="0" aria-label="Recovered sheets" placeholder="OK" className={`w-14 px-1.5 py-1 rounded-lg text-[11px] ${t.inputBg}`} value={draft.recoveredQty} onChange={(e) => setReworkDraft({ ...reworkDraft, [rec.id]: { ...draft, recoveredQty: e.target.value } })} />
                          <input type="number" min="0" aria-label="Scrapped sheets" placeholder="Scrap" className={`w-14 px-1.5 py-1 rounded-lg text-[11px] ${t.inputBg}`} value={draft.scrapQty} onChange={(e) => setReworkDraft({ ...reworkDraft, [rec.id]: { ...draft, scrapQty: e.target.value } })} />
                          <button
                            type="button"
                            className={btnGreen}
                            onClick={() => {
                              try {
                                factoryStore.completeRework({ dispositionId: rec.id, ...draft });
                                showToast('Rework closed.');
                              } catch (err) {
                                showToast(err.message, true);
                              }
                            }}
                          >
                            Close
                          </button>
                        </div>
                      ) : (
                        <span className={`text-[10px] ${t.textMuted}`}>Done</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            />
          </DataCard>
          <JobLedger data={data} theme={theme} showToast={showToast} />
        </div>
      )}

      {/* MODAL: RECORD DRYING */}
      <AppModal
        open={modal === 'dry'}
        title="Record Drying / Sorting"
        subtitle="Own factory employees drying raw material before issuing to contractors."
        theme={theme}
        maxWidth="max-w-lg"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitDry}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Drying</button></>}
      >
        <Field label="Purchase Lot">
          <select required value={drying.lotId} onChange={(e) => setDrying({ ...drying, lotId: e.target.value })} className={inputCls}>
            <option value="">Choose purchase lot</option>
            {undriedLots.map((lot) => (
              <option key={lot.id} value={lot.id}>
                {lotLabel(lot)} · {availableDryQty(lot)} {lot.unit} available
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Usable Dry Qty">
            <input required type="number" min="0" step="0.01" max={drying.lotId ? availableDryQty(receipts.find((l) => l.id === drying.lotId) || {}) : undefined} value={drying.dryQty} onChange={(e) => setDrying({ ...drying, dryQty: e.target.value })} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Own Worker Hours">
            <input required type="number" min="0" step="0.01" value={drying.workerHours} onChange={(e) => setDrying({ ...drying, workerHours: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
        </div>
        <Field label="Notes (moisture / floor)">
          <input type="text" value={drying.note} onChange={(e) => setDrying({ ...drying, note: e.target.value })} className={inputCls} />
        </Field>
      </AppModal>

      {/* MODAL: ADD CONTRACTOR */}
      <AppModal
        open={modal === 'addContractor'}
        title="Add Contractor"
        theme={theme}
        maxWidth="max-w-md"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitAddContractor}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Contractor</button></>}
      >
        <Field label="Contractor Name">
          <input required type="text" value={contractorForm.name} onChange={(e) => setContractorForm({ ...contractorForm, name: e.target.value })} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="10-Digit Mobile">
            <input required type="tel" value={contractorForm.phone} onChange={(e) => setContractorForm({ ...contractorForm, phone: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Default Rate / Sheet ₹">
            <input required type="number" min="0" step="0.01" value={contractorForm.ratePerSheet} onChange={(e) => setContractorForm({ ...contractorForm, ratePerSheet: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
        </div>
      </AppModal>

      {/* MODAL: GIVE MATERIAL */}
      <AppModal
        open={modal === 'issue'}
        title="Give Raw Material to Contractor"
        subtitle="Direct material issue — stock deducts immediately."
        theme={theme}
        maxWidth="max-w-xl"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitIssue}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Issue Material</button></>}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Field label="Contractor">
            <select required value={issue.contractorId} onChange={(e) => setIssue({ ...issue, contractorId: e.target.value })} className={inputCls}>
              <option value="">Select contractor</option>
              {contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Issue Date">
            <input type="date" required value={issue.date} onChange={(e) => setIssue({ ...issue, date: e.target.value })} className={inputCls} />
          </Field>
        </div>

        <div className={`rounded-xl p-3 space-y-2 ${t.subtleBg}`}>
          <div className="grid grid-cols-12 gap-2 items-end">
            <Field label="Raw Material" className="col-span-12 sm:col-span-5">
              <select value={issue.rawId} onChange={(e) => setIssue({ ...issue, rawId: e.target.value, lotId: '' })} className={inputCls}>
                <option value="">Choose material</option>
                {rawList.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.stockQty} {r.unit})</option>)}
              </select>
            </Field>
            <Field label="Dried Lot (opt)" className="col-span-6 sm:col-span-3">
              <select value={issue.lotId} onChange={(e) => setIssue({ ...issue, lotId: e.target.value })} className={inputCls}>
                <option value="">General</option>
                {receipts.filter((l) => l.rawId === issue.rawId && l.drying?.remainingQty > 0).map((l) => (
                  <option key={l.id} value={l.id}>{l.grnNumber} ({l.drying.remainingQty})</option>
                ))}
              </select>
            </Field>
            <Field label="Qty" className="col-span-4 sm:col-span-2">
              <input type="number" min="0.01" step="0.01" value={issue.qty} onChange={(e) => setIssue({ ...issue, qty: e.target.value })} className={`${inputCls} font-mono`} />
            </Field>
            <div className="col-span-2 pb-0.5">
              <button type="button" onClick={addMaterialLine} className="w-full py-2 rounded-xl bg-teal-600 text-white font-bold text-xs cursor-pointer">
                + Add
              </button>
            </div>
          </div>
          {materials.length > 0 && (
            <div className="space-y-1 pt-1">
              {materials.map((m, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs">
                  <span>{rawList.find((r) => r.id === m.rawId)?.name} · <strong>{m.qty}</strong></span>
                  <button type="button" onClick={() => setMaterials(materials.filter((_, i) => i !== idx))} className="text-rose-600 font-bold cursor-pointer">Remove</button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Field label="Work / Description">
            <input type="text" placeholder="e.g. 18mm commercial lot" value={issue.note} onChange={(e) => setIssue({ ...issue, note: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Split Cost By">
            <select value={issue.costBasis} onChange={(e) => setIssue({ ...issue, costBasis: e.target.value })} className={inputCls}>
              <option value="AREA">Area (Sq.Ft)</option>
              <option value="PIECE">Pieces (Sheets)</option>
            </select>
          </Field>
        </div>
      </AppModal>

      {/* MODAL: RECEIVE READY */}
      <AppModal
        open={modal === 'receive' && Boolean(activeJob)}
        title={`Receive Ready Goods — ${activeJob?.number || ''}`}
        subtitle={activeJob?.contractorName || ''}
        theme={theme}
        maxWidth="max-w-2xl"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitReceive}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Record Receipt</button></>}
      >
        {activeJob && (
          <>
            {activeJob.workflow === 'SAME_SITE' ? (
              <div className={`rounded-xl p-3 text-xs ${t.subtleBg}`}>
                <strong>Legacy Job:</strong> {(activeJob.pressRuns || []).length} older press runs preserved.
              </div>
            ) : (
              <div className={`rounded-xl p-3 space-y-2 ${t.subtleBg}`}>
                <div className="text-[10px] font-black uppercase tracking-wider opacity-75">Ready Output by Product / Size</div>
                <div className="grid grid-cols-12 gap-2 items-end">
                  <Field label="Product" className="col-span-12 sm:col-span-5">
                    <select value={outputDraft.productId} onChange={(e) => setOutputDraft({ ...outputDraft, productId: e.target.value })} className={inputCls}>
                      <option value="">Choose product</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sizeId})</option>)}
                    </select>
                  </Field>
                  <Field label="Accepted" className="col-span-4 sm:col-span-2">
                    <input type="number" min="0" step="1" value={outputDraft.goodQty} onChange={(e) => setOutputDraft({ ...outputDraft, goodQty: e.target.value })} className={`${inputCls} font-mono`} />
                  </Field>
                  <Field label="Rejected" className="col-span-4 sm:col-span-2">
                    <input type="number" min="0" step="1" value={outputDraft.rejectedQty} onChange={(e) => setOutputDraft({ ...outputDraft, rejectedQty: e.target.value })} className={`${inputCls} font-mono`} />
                  </Field>
                  <div className="col-span-4 sm:col-span-3">
                    <button
                      type="button"
                      className="w-full py-2 rounded-xl bg-teal-600 text-white font-bold text-xs cursor-pointer"
                      onClick={() => {
                        if (!outputDraft.productId || Number(outputDraft.goodQty || 0) + Number(outputDraft.rejectedQty || 0) <= 0) {
                          return setModalError('Select a product and enter qty.');
                        }
                        setModalError('');
                        setOutputs([...outputs, { productId: outputDraft.productId, goodQty: Number(outputDraft.goodQty || 0), rejectedQty: Number(outputDraft.rejectedQty || 0) }]);
                        setOutputDraft({ productId: '', goodQty: '', rejectedQty: '' });
                      }}
                    >
                      + Add Size
                    </button>
                  </div>
                </div>
                {outputs.map((o, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs">
                    <span>{products.find((p) => p.id === o.productId)?.name} · OK <strong>{o.goodQty}</strong> · Rej <strong>{o.rejectedQty}</strong></span>
                    <button type="button" onClick={() => setOutputs(outputs.filter((_, i) => i !== idx))} className="text-rose-600 font-bold cursor-pointer">Remove</button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[10px] font-black uppercase tracking-wider opacity-75">Material Account (Issued vs Used / Returned / Waste)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeJob.materials.map((m) => {
                  const left = round2(m.qty - Number(returns[m.rawId] || 0) - Number(waste[m.rawId] || 0) - Number(used[m.rawId] || 0));
                  return (
                    <div key={m.rawId} className={`rounded-xl p-2.5 space-y-2 ${t.subtleBg}`}>
                      <div className="flex justify-between font-bold">
                        <span>{m.name}</span>
                        <span className="font-mono text-[11px] opacity-75">Issued {m.qty} {m.unit}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <Field label="Used">
                          <input type="number" min="0" step="0.01" required value={used[m.rawId] ?? ''} onChange={(e) => setUsed({ ...used, [m.rawId]: e.target.value })} className={`${inputCls} font-mono`} />
                        </Field>
                        <Field label="Returned">
                          <input type="number" min="0" step="0.01" value={returns[m.rawId] || ''} onChange={(e) => setReturns({ ...returns, [m.rawId]: e.target.value })} className={`${inputCls} font-mono`} />
                        </Field>
                        <Field label="Waste">
                          <input type="number" min="0" step="0.01" value={waste[m.rawId] || ''} onChange={(e) => setWaste({ ...waste, [m.rawId]: e.target.value })} className={`${inputCls} font-mono`} />
                        </Field>
                      </div>
                      <div className={`text-[11px] font-bold ${left < 0 ? 'text-rose-600' : t.textSoft}`}>Left with contractor: {left} {m.unit}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <section className={`rounded-xl p-3 space-y-2 ${t.subtleBg}`} aria-label="Optional press usage">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <div className="text-xs font-black">Press Usage (Optional)</div>
                  <p className={`text-[11px] ${t.textMuted}`}>Add one entry per round. Times are IST; no effect on payment or stock.</p>
                </div>
                <button type="button" disabled={pressUsageRounds.length >= MAX_PRESS_ROUNDS} onClick={() => setPressUsageRounds(rows => [...rows, { machine: '', start: '', end: '' }])} className={`${btnSubtle} disabled:opacity-50`}><Plus className="w-3 h-3 inline" /> Add Round</button>
              </div>
              {pressUsageRounds.map((round, index) => {
                const change = (key, value) => setPressUsageRounds(rows => rows.map((row, i) => i === index ? { ...row, [key]: value } : row));
                return <div key={index} className="rounded-lg border border-stone-400/30 p-2 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold"><span>Round {index + 1}</span><button type="button" aria-label={`Remove round ${index + 1}`} onClick={() => setPressUsageRounds(rows => rows.filter((_, i) => i !== index))} className="text-rose-600 cursor-pointer">Remove</button></div>
                  <Field label={`Press / Machine (optional) – Round ${index + 1}`}><input type="text" maxLength={80} value={round.machine} onChange={e => change('machine', e.target.value)} className={inputCls} placeholder="e.g. Press 1" /></Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Field label={`Start (IST) – Round ${index + 1}`}><input type="datetime-local" min={activeJob.date + 'T00:00'} max={todayISO() + 'T23:59'} value={round.start} onChange={e => change('start', e.target.value)} className={inputCls} /></Field>
                    <Field label={`End (IST) – Round ${index + 1}`}><input type="datetime-local" min={activeJob.date + 'T00:00'} max={todayISO() + 'T23:59'} value={round.end} onChange={e => change('end', e.target.value)} className={inputCls} /></Field>
                  </div>
                </div>;
              })}
            </section>
            <JobRates data={data} lines={lines} setLines={setLines} costs={costs} setCosts={setCosts} field={inputCls} selectedJob={activeJob} outputs={outputs} />
          </>
        )}
      </AppModal>

      {/* MODAL: JOB DETAILS / QC APPROVAL */}
      <AppModal
        open={modal === 'jobDetail' && Boolean(activeJob)}
        title={`Job ${activeJob?.number || ''} — ${activeJob?.contractorName || ''}`}
        subtitle={`Status: ${activeJob?.status || ''} · Charge: ${fmtINR(activeJob?.charge || 0)}`}
        theme={theme}
        maxWidth="max-w-2xl"
        error={modalError}
        onClose={closeModal}
        footer={
          activeJob?.status === 'RECEIVED' ? (
            <>
              <button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button>
              <button
                type="button"
                disabled={activeWarnings.length > 0 && (activeRole !== 'OWNER' || !ownerReview.trim())}
                onClick={() => {
                  try {
                    factoryStore.approveContractJob(activeJob.id, { reviewReason: ownerReview });
                    closeModal();
                    showToast('Approved goods added to Godown Stock.');
                  } catch (err) {
                    setModalError(err.message);
                  }
                }}
                className={`${btnPrimary} disabled:opacity-50`}
              >
                Approve &amp; Add to Stock
              </button>
            </>
          ) : (
            <button type="button" onClick={closeModal} className={btnSubtle}>Close</button>
          )
        }
      >
        {activeJob && (
          <>
            <DataTable
              theme={theme}
              minWidth="min-w-[500px]"
              headers={[
                { label: 'Issued Material' },
                { label: 'Issued', align: 'right' },
                { label: 'Used', align: 'right' },
                { label: 'Returned', align: 'right' },
                { label: 'Waste', align: 'right' },
              ]}
              rows={activeJob.materials.map((m) => {
                const r = activeJob.rawReturns?.find((x) => x.rawId === m.rawId);
                return (
                  <tr key={m.rawId}>
                    <td className="px-3 py-2 font-bold">{m.name}</td>
                    <td className="px-3 py-2 text-right font-mono">{m.qty} {m.unit}</td>
                    <td className="px-3 py-2 text-right font-mono">{r ? r.usedQty : '—'}</td>
                    <td className="px-3 py-2 text-right font-mono">{r ? r.returnedQty : '—'}</td>
                    <td className="px-3 py-2 text-right font-mono">{r ? r.wasteQty : '—'}</td>
                  </tr>
                );
              })}
            />
            {!!activeJob.outputs?.length && (
              <div className={`rounded-xl p-3 text-xs ${t.subtleBg}`}>
                <strong>Finished Goods:</strong> {activeJob.outputs.map((o) => `${o.name} (${o.sizeId}) OK ${o.goodQty}, Rej ${o.rejectedQty}`).join(' · ')}
              </div>
            )}
            <section aria-label="Press usage record" className={`rounded-xl p-3 space-y-2 text-xs ${t.subtleBg}`}>
              <div className="font-black">Press Usage — {activeJob.pressUsageRounds?.length || 0} recorded rounds (IST)</div>
              {!!activeJob.pressUsageRounds?.length ? (
                <div className="space-y-1">
                  {activeJob.pressUsageRounds.map((round, index) => (
                    <div key={index} className="rounded-lg border border-stone-400/30 p-2">
                      <strong>Round {index + 1}{round.machine ? ` · ${round.machine}` : ''}</strong>
                      <div className="font-mono text-[11px]">Start: {round.start.replace('T', ' ')} · End: {round.end.replace('T', ' ')}</div>
                      <div>{round.durationMinutes} min</div>
                    </div>
                  ))}
                  <div className="font-bold">Total press time: {activeJob.pressUsageRounds.reduce((sum, round) => sum + round.durationMinutes, 0)} min</div>
                </div>
              ) : <div className={t.textMuted}>No optional press rounds recorded.</div>}
            </section>
            <JobBalance job={activeJob} field={inputCls} button={btnPrimary} run={(fn, msg) => { try { fn(); showToast(msg); } catch (e) { setModalError(e.message); } }} />
            {activeWarnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-amber-950">
                <strong>Owner review required before adding stock:</strong>
                <ul className="list-disc pl-4">{activeWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                {activeRole === 'OWNER' ? (
                  <input value={ownerReview} onChange={(e) => setOwnerReview(e.target.value)} placeholder="Confirm material check & reason" className={inputCls} />
                ) : (
                  <p className="font-bold">Ask the Owner to approve this job.</p>
                )}
              </div>
            )}
          </>
        )}
      </AppModal>

      {/* MODAL: PAY CONTRACTOR */}
      <AppModal
        open={modal === 'pay' && Boolean(activeJob)}
        title={`Pay Contractor — ${activeJob?.number || ''}`}
        subtitle={`${activeJob?.contractorName || ''} · Payable: ${activeJob ? fmtINR(contractorSettlement(data, activeJob).payable) : ''}`}
        theme={theme}
        maxWidth="max-w-sm"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitPay}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Approve &amp; Pay</button></>}
      >
        <Field label="Mode">
          <Mode className={inputCls} value={payMode} onChange={(e) => setPayMode(e.target.value)} />
        </Field>
        <Field label="Amount ₹">
          <input type="number" min="0.01" step="0.01" max={activeJob ? contractorSettlement(data, activeJob).payable : undefined} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} font-mono font-bold`} />
        </Field>
      </AppModal>

      {/* MODAL: ADVANCE / DEDUCTION */}
      <AppModal
        open={modal === 'adj'}
        title="Contractor Advance / Deduction"
        theme={theme}
        maxWidth="max-w-md"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitAdj}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Entry</button></>}
      >
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Contractor">
            <select required value={adj.contractorId} onChange={(e) => setAdj({ ...adj, contractorId: e.target.value, jobId: '' })} className={inputCls}>
              <option value="">Select</option>
              {contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Type">
            <select value={adj.type} onChange={(e) => setAdj({ ...adj, type: e.target.value })} className={inputCls}>
              <option value="ADVANCE">Advance</option>
              <option value="DEDUCTION">Deduction</option>
            </select>
          </Field>
        </div>
        <Field label="Apply to Approved Job (optional)">
          <select value={adj.jobId} onChange={(e) => setAdj({ ...adj, jobId: e.target.value })} className={inputCls}>
            <option value="">Unallocated</option>
            {jobs.filter((j) => j.contractorId === adj.contractorId && j.status === 'APPROVED').map((j) => (
              <option key={j.id} value={j.id}>{j.number} · {fmtINR(contractorSettlement(data, j).net)} due</option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Amount ₹">
            <input required type="number" min="0.01" step="0.01" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Mode">
            <Mode className={inputCls} value={adj.mode} onChange={(e) => setAdj({ ...adj, mode: e.target.value })} />
          </Field>
        </div>
        <Field label="Note">
          <input type="text" placeholder="Weekly advance / shortage" value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} className={inputCls} />
        </Field>
      </AppModal>

      {/* MODAL: CLASSIFY REJECTED */}
      <AppModal
        open={modal === 'rework'}
        title="Classify Rejected Sheets"
        theme={theme}
        maxWidth="max-w-md"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitQuality}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Classification</button></>}
      >
        <Field label="Job & Rejected Product">
          <select required value={quality.target} onChange={(e) => setQuality({ ...quality, target: e.target.value })} className={inputCls}>
            <option value="">Select rejected output</option>
            {jobs
              .filter((j) => ['APPROVED', 'SETTLED'].includes(j.status))
              .flatMap((j) =>
                (j.outputs || [])
                  .filter((o) => o.rejectedQty > 0)
                  .map((o) => {
                    const done = dispositions.filter((d) => d.jobId === j.id && d.productId === o.productId).reduce((s, d) => s + d.qty, 0);
                    return (
                      <option key={`${j.id}:${o.productId}`} value={`${j.id}:${o.productId}`} disabled={done >= o.rejectedQty}>
                        {j.number} · {o.name} ({o.sizeId}) · {o.rejectedQty - done} left
                      </option>
                    );
                  })
              )}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Qty">
            <input required type="number" min="1" step="1" value={quality.qty} onChange={(e) => setQuality({ ...quality, qty: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Outcome">
            <select value={quality.outcome} onChange={(e) => setQuality({ ...quality, outcome: e.target.value })} className={inputCls}>
              <option value="REWORK">Rework</option>
              <option value="SCRAP">Scrap</option>
            </select>
          </Field>
        </div>
        <Field label="Reason">
          <input required type="text" value={quality.reason} onChange={(e) => setQuality({ ...quality, reason: e.target.value })} className={inputCls} />
        </Field>
      </AppModal>
    </div>
  );
}
