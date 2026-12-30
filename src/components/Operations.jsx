import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { factoryStore as store } from '../services/factoryStore.js';
import { todayISO, fmtINR, round2, exportRowsToCSV } from '../utils/plywoodMath.js';
import { sum, dueFor, priceJob } from '../utils/finance.js';
import { forecast, bookRows, briefing, custody } from '../utils/control.js';
import { Printer, Download, ArrowUpRight, CheckCircle2 } from 'lucide-react';

function panel(t) {
  return 'ops ' + t.cardBg + ' ' + t.textMain + ' rounded-2xl p-4 mb-3 text-xs space-y-3 shadow-sm';
}
function submit(e, save, toast) {
  e.preventDefault();
  try {
    const f = e.currentTarget;
    save(Object.fromEntries(new FormData(f)));
    f.reset();
    toast('Entry recorded');
  } catch (ex) {
    toast(ex.message, true);
  }
}
const productLabel = (p) => [p.name, p.thickness, p.sizeId, p.design].filter(Boolean).join(' · ');
function Items({ list, name, label }) {
  return (
    <select aria-label={label} required name={name}>
      <option value="">{label}</option>
      {list.map((r) => (
        <option key={r.id} value={r.id}>
          {r.sizeId ? productLabel(r) : r.name}
        </option>
      ))}
    </select>
  );
}
export function Mode(props) {
  return (
    <select aria-label="Payment mode" name="mode" {...props}>
      {['Cash', 'Bank', 'UPI', 'Cheque', 'Other'].map((m) => (
        <option key={m}>{m}</option>
      ))}
    </select>
  );
}
export function Report({ title, company, headers, rows, summary, slip = false }) {
  const [print, setPrint] = useState(false);
  const table = (
    <>
      <div className="ops-table">
        <table>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, k) => (
                  <td key={k}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-3 opacity-70">No entries in this selection.</p>}
      </div>
      <p className="font-bold mt-2">{summary}</p>
    </>
  );
  return (
    <div>
      <div className="flex items-center flex-wrap gap-2 mb-2">
        <strong className="grow">{title}</strong>
        <button disabled={!rows.length} onClick={() => exportRowsToCSV(title.replace(/\W+/g, '-') + '.csv', headers, rows)}>
          <Download size={14} /> CSV
        </button>
        <button disabled={!rows.length} onClick={() => setPrint(true)}>
          <Printer size={14} /> Print
        </button>
      </div>
      {table}
      {print &&
        createPortal(
          <div className="ops-paper fixed inset-0 z-[180] overflow-auto bg-white text-slate-950 p-6 text-xs">
            <section className="max-w-4xl mx-auto space-y-4">
              <nav className="print:hidden flex gap-5">
                <button onClick={() => setPrint(false)}>← Close</button>
                <button className="font-bold" onClick={() => window.print()}>
                  Print / PDF
                </button>
              </nav>
              <h1 className="text-2xl font-bold">{company.factoryName}</h1>
              <p>
                {company.address} · {company.phone} {company.gstin}
              </p>
              <h2 className="font-bold text-lg">{title}</h2>
              {table}
              {slip && (
                <div className="flex justify-between pt-16">
                  <span>Issued by __________________</span>
                  <span>Received by __________________</span>
                </div>
              )}
            </section>
          </div>,
          document.body
        )}
    </div>
  );
}
export function Crew({ data: d, theme, showToast }) {
  const [filter, set] = useState('all'),
    [date, setDate] = useState(todayISO());
  const rows = (d.assignments || []).filter((a) => a.date === date && (filter === 'all' || (filter === 'company' ? !a.sourceId : a.sourceId === filter)));
  return (
    <details className={panel(theme)}>
      <summary>Daily work allocation · company &amp; contractor</summary>
      <p>Assign hours to tasks separately from attendance. A worker may split the day across jobs.</p>
      <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.assignWorker(v), showToast)}>
        <Items list={d.employees} name="empId" label="Worker" />
        <input aria-label="Date" type="date" required name="date" value={date} onChange={(e) => setDate(e.target.value)} max={todayISO()} />
        <select aria-label="Shift" name="shift">
          <option>Day</option>
          <option>Night</option>
        </select>
        <input aria-label="Work / process" name="task" required list="tasks" placeholder="Work / process" />
        <datalist id="tasks">
          {['Drying', 'Press', 'Door assembly', 'Finishing', 'Sanding', 'Loading'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </datalist>
        <select aria-label="Job reference" name="jobId">
          <option value="">General duty</option>
          {d.contractJobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.number} · {j.contractorName}
            </option>
          ))}
        </select>
        <input aria-label="Hours" name="hours" type="number" step=".01" min=".01" max="24" required placeholder="Hours" />
        <button>Assign hours</button>
      </form>
      <select aria-label="Labour filter" value={filter} onChange={(e) => set(e.target.value)}>
        <option value="all">Combined workforce</option>
        <option value="company">Company only</option>
        {d.contractors.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <Report
        title={'Work log · ' + date}
        company={d.settings}
        headers={['Worker', 'Source', 'Shift', 'Task', 'Job', 'Hours', 'Wages']}
        rows={rows.map((a) => [
          d.employees.find((e) => e.id === a.empId)?.name,
          d.contractors.find((c) => c.id === a.sourceId)?.name || 'Company',
          a.shift,
          a.task,
          d.contractJobs.find((j) => j.id === a.jobId)?.number || 'General',
          a.hours,
          a.included ? 'Contract' : 'Payroll',
        ])}
        summary={sum(rows, (a) => a.hours) + ' worker hours'}
      />
    </details>
  );
}
export function JobLedger({ data: d, theme, showToast }) {
  const [id, set] = useState(''),
    c = d.contractors.find((x) => x.id === id);
  const jobs = d.contractJobs.filter((j) => !id || j.contractorId === id);
  const ledger = [
    ...jobs.filter((j) => ['APPROVED', 'SETTLED'].includes(j.status)).map((j) => [j.approvedOn, j.contractorName, j.number, 'Labour', j.charge]),
    ...[...d.contractorPayments, ...d.contractorAdvances]
      .filter((a) => !id || id === a.contractorId)
      .map((a) => [
        a.date,
        d.contractors.find((c) => c.id === a.contractorId)?.name,
        jobs.find((j) => j.id === a.jobId)?.number || 'Unallocated',
        (a.type || 'Payment') + ' · ' + a.mode,
        -a.amount,
      ]),
  ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const rows = custody(d).filter((r) => !id || id === r.contractorId);
  return (
    <details className={panel(theme)}>
      <summary>Contract rates, custody &amp; passbook · {fmtINR(sum(rows, (r) => r.value))} held</summary>
      <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.saveWorkRate(v), showToast)}>
        <Items list={d.contractors} name="contractorId" label="Contractor" />
        <Items list={d.finishedProducts} name="productId" label="Product" />
        <input aria-label="Work · e.g. sanding" name="task" placeholder="Work · e.g. sanding" required />
        <input aria-label="Rate per unit" name="unit" required list="work-units" placeholder="Rate per unit" />
        <datalist id="work-units">
          {['piece', 'sheet', 'door', 'sqft', 'running foot', 'cubic foot', 'kg', 'hour', 'day', 'shift', 'batch', 'fixed'].map((u) => (
            <option key={u}>{u}</option>
          ))}
        </datalist>
        <input aria-label="Work rate" required name="rate" type="number" min="0" step=".01" placeholder="₹ per unit" />
        <button>Save rate</button>
      </form>
      <select value={id} onChange={(e) => set(e.target.value)} aria-label="Contractor register">
        <option value="">All contractors</option>
        {d.contractors.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <Report
        company={d.settings}
        title="Work rates"
        headers={['Date', 'Contractor', 'Product', 'Task', 'Unit', 'Rate']}
        rows={(d.workRates || [])
          .filter((r) => !id || r.contractorId === id)
          .map((r) => [
            r.date,
            d.contractors.find((c) => c.id === r.contractorId)?.name,
            d.finishedProducts.find((p) => p.id === r.productId)?.name,
            r.task,
            r.unit,
            r.rate,
          ])}
      />
      <Report
        company={d.settings}
        title="Material with contractors"
        headers={['Job', 'Contractor', 'Material', 'Unit', 'Issued', 'Used', 'Returned', 'Waste', 'Held', 'Held ₹']}
        rows={rows.map((r) => [r.job, r.name, r.material, r.unit, r.issued, r.used, r.returned, r.waste, r.held, r.value])}
      />
      <Report
        company={d.settings}
        title={'Passbook · ' + (c?.name || 'All contractors')}
        headers={['Date', 'Contractor', 'Job', 'Entry', 'Amount ₹']}
        rows={ledger}
        summary={'Ledger movement ' + fmtINR(sum(ledger, (r) => r[4]))}
      />
      {jobs.map((j) => (
        <details key={j.id}>
          <summary>
            {j.number} · {j.contractorName} · {j.date}
          </summary>
          <Report
            title={'Material issue slip · ' + j.number}
            company={d.settings}
            slip
            headers={['Material', 'Quantity', 'Unit']}
            rows={j.materials.map((m) => [m.name, m.qty, m.unit])}
            summary={[j.date, j.contractorName, j.note].join(' · ')}
          />
        </details>
      ))}
    </details>
  );
}
export function JobRates({ data: d, selectedJob: j, field, outputs, lines, setLines, costs, setCosts }) {
  const goods = j.workflow === 'SAME_SITE' ? j.pressRuns : outputs;
  const rates = (d.workRates || []).filter((r) => r.contractorId === j.contractorId && goods.some((o) => o.productId === r.productId));
  let total;
  try {
    total = fmtINR(
      sum(
        priceJob(
          d,
          d.contractors.find((c) => c.id === j.contractorId),
          goods,
          lines
        ),
        (r) => r.amount
      )
    );
  } catch (e) {
    total = e.message;
  }
  return (
    <div className="ops text-xs space-y-2">
      <strong>Labour · {total}</strong>
      <p>Standard rate applies to products without a selected rate. Choose one rate per work step.</p>
      {rates.map((r) => {
        const chosen = lines.find((l) => l.id === r.id);
        return (
          <div key={r.id}>
            <label>
              <input type="checkbox" checked={!!chosen} onChange={() => setLines(chosen ? lines.filter((l) => l !== chosen) : [...lines, { id: r.id }])} />{' '}
              {d.finishedProducts.find((p) => p.id === r.productId)?.name} · {r.task} · ₹{r.rate}/{r.unit} · {r.date}
            </label>
            {chosen && !['piece', 'sheet', 'door', 'sqft', 'fixed'].includes(r.unit) && (
              <input
                aria-label="Rate quantity"
                type="number"
                min=".01"
                step=".01"
                className={field}
                placeholder={'Measured ' + r.unit}
                onChange={(e) => setLines(lines.map((l) => (l === chosen ? { ...l, quantity: e.target.value } : l)))}
              />
            )}
          </div>
        );
      })}
      <details>
        <summary>Allocate recorded company expenses</summary>
        {d.expenses
          .filter((e) => e.status !== 'VOID' && !d.contractJobs.some((x) => x.expenseIds?.includes(e.id)))
          .map((e) => (
            <label className="block" key={e.id}>
              <input
                type="checkbox"
                checked={costs.includes(e.id)}
                onChange={() => setCosts(costs.includes(e.id) ? costs.filter((k) => k !== e.id) : [...costs, e.id])}
              />{' '}
              {e.date} · {e.title} · {fmtINR(e.amount)}
            </label>
          ))}
      </details>
    </div>
  );
}
export function JobBalance({ job, field, button, run }) {
  return (
    <div className="my-2 text-xs space-y-1">
      {job.rates?.map((r, i) => (
        <p key={i}>
          {r.task} · {r.qty} {r.unit} × ₹{r.rate} = {fmtINR(r.amount)}
        </p>
      ))}
      {!!job.overhead && <p>Company expenses · {fmtINR(job.overhead)}</p>}
      {job.rawReturns
        ?.filter((r) => r.pendingQty > 0)
        .map((r) => (
          <form
            key={r.rawId}
            className="flex gap-2 flex-wrap items-center"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              run(() => store.resolveCustody({ jobId: job.id, rawId: r.rawId, ...values }), 'Custody updated');
            }}
          >
            <b>
              {job.materials.find((m) => m.rawId === r.rawId)?.name} · pending {r.pendingQty}
            </b>
            <select aria-label="Kind" className={field} name="kind">
              <option value="returnedQty">Returned</option>
              <option value="usedQty">Consumed</option>
              <option value="wasteQty">Waste</option>
            </select>
            <input
              aria-label="Qty"
              className={field + ' w-28'}
              type="number"
              min=".01"
              max={r.pendingQty}
              step=".01"
              name="quantity"
              required
              placeholder="Qty"
            />
            <button className={button}>Reconcile</button>
          </form>
        ))}
    </div>
  );
}

export function Challans({ data: d, theme, activeRole = 'OWNER', showToast }) {
  return (
    <details className={panel(theme)}>
      <summary>Delivery challans · {d.challans?.filter((c) => c.status === 'OUT').length || 0} open</summary>
      <p>
        Independent non-sale movement. Available stock decreases until goods return. For a billed sale, use shipments below to avoid a second stock deduction.
      </p>
      <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.createChallan(v), showToast)}>
        <Items name="productId" list={d.finishedProducts} label="Finished product" />
        <input aria-label="Pieces" name="qty" required type="number" min="1" placeholder="Pieces" />
        <input aria-label="Recipient" name="party" required placeholder="Recipient" />
        <input aria-label="Delivery address" name="destination" required placeholder="Delivery address" />
        <input aria-label="Vehicle number" name="vehicle" required placeholder="Vehicle number" />
        <select aria-label="Purpose" name="purpose">
          <option>Job work</option>
          <option>Repair</option>
          <option>Sample on return</option>
          <option>Temporary transfer</option>
        </select>
        <input aria-label="Reference / instructions" name="reference" placeholder="Reference / instructions" />
        <input aria-label="Date" type="date" name="date" required defaultValue={todayISO()} max={todayISO()} />
        <button>Create challan</button>
      </form>
      {(d.challans || []).map((c) => (
        <article key={c.id} className="border-t pt-3 space-y-2">
          <Report
            slip
            company={d.settings}
            title={'Delivery challan · ' + c.number + ' · ' + c.status}
            headers={['Date', 'Recipient', 'Destination', 'Product', 'Pieces', 'Vehicle']}
            rows={[[c.date, c.party, c.destination, c.product, c.qty, c.vehicle]]}
            summary={[c.purpose, c.reference, c.closedOn, c.reason].filter(Boolean).join(' · ')}
          />
          {c.status === 'OUT' && (
            <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.cancelChallan({ id: c.id, ...v, returned: v.action === 'Return' }), showToast)}>
              <select aria-label="Action" name="action">
                <option>Return</option>
                <option>Cancel</option>
              </select>
              <input aria-label="Return reference or cancellation reason" required placeholder="Return reference or cancellation reason" name="reason" />
              <button>Restore {c.qty} pieces</button>
            </form>
          )}
        </article>
      ))}
    </details>
  );
}

function Planning({ d, showToast }) {
  const view = forecast(d);
  return (
    <details>
      <summary>
        7-day plan · {fmtINR(view.commitments)} committed · {fmtINR(view.expected)} expected
      </summary>
      <p className="my-2">
        {view.known
          ? view.gap > 0
            ? 'Funding gap before collections ' + fmtINR(view.gap)
            : 'Balance after commitments ' + fmtINR(-view.gap)
          : 'Record both openings and check unclassified payments before relying on balances.'}{' '}
        Plans do not move money. Record actual entries separately, then close the plan.
      </p>
      <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.planCash(v), showToast)}>
        <select aria-label="Kind" name="kind">
          <option>Payment</option>
          <option>Collection</option>
        </select>
        <input aria-label="Party & reference" name="note" placeholder="Party & reference" required />
        <input aria-label="Amount" name="amount" type="number" step=".01" min=".01" placeholder="Amount" required />
        <input aria-label="Date" type="date" name="date" min={todayISO()} required />
        <button>Plan only</button>
      </form>
      {(d.cashPlan || [])
        .filter((r) => r.open)
        .map((r) => (
          <div className="flex gap-2 items-center" key={r.id}>
            <span className="grow">
              {r.date} · {r.note} · {r.kind} · {fmtINR(r.amount)}
            </span>
            <button onClick={() => store.closePlan(r.id)}>Mark closed</button>
          </div>
        ))}
    </details>
  );
}
export function Books({ data: d, theme, showToast }) {
  const [from, start] = useState(''),
    [to, end] = useState(''),
    [type, set] = useState('All');
  const dated = (r) => (!from || r.date >= from) && (!to || r.date <= to);
  const book = bookRows(d),
    rows = book.filter(dated);
  const total = (account) => sum(book, (r) => (r.account === account && (!to || r.date <= to) ? r.value : 0));
  const company = d.settings;
  const sales = d.bills.filter((b) => dated(b) && b.status !== 'VOID' && (type === 'All' || type === b.billType));
  const purchases = d.purchaseBills.filter(
    (b) =>
      dated(b) &&
      (type === 'All' ||
        type === (b.purchaseDetails?.documentType === 'GST_INVOICE' ? 'GST' : b.purchaseDetails?.documentType === 'INTERNAL_VOUCHER' ? 'NON_GST' : 'UNKNOWN'))
  );
  return (
    <details className={panel(theme)}>
      <summary>Cash &amp; bank · purchase returns · combined registers</summary>
      <div className="ops-form">
        <label>
          From <input type="date" value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Through <input type="date" value={to} onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      <p>Book balances through {to || 'today'} include opening entries. Mixed or missing payment modes remain unclassified.</p>
      <div className="grid grid-cols-3 gap-2">
        {['Cash', 'Bank', 'Unclassified'].map((k) => (
          <div key={k} className={theme.subtleBg + ' p-2 rounded-xl break-words'}>
            {k}
            <b className="block text-sm">{fmtINR(total(k))}</b>
          </div>
        ))}
      </div>
      <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.recordCash(v), showToast)}>
        <select aria-label="Kind" name="kind">
          {['Opening cash', 'Opening bank', 'Cash to bank', 'Bank to cash', 'Capital cash', 'Capital bank', 'Withdrawal cash', 'Withdrawal bank'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <input aria-label="Date" required type="date" name="date" defaultValue={todayISO()} max={todayISO()} />
        <input aria-label="Amount" required placeholder="₹ amount" type="number" name="amount" min="0" step=".01" />
        <input aria-label="Reference" required name="note" placeholder="Reference" />
        <button>Post entry</button>
      </form>
      <Planning d={d} showToast={showToast} />
      <Report
        company={company}
        title="Money movements"
        headers={['Date', 'Account', 'Mode', 'Entry', 'In ₹', 'Out ₹']}
        rows={rows.map((r) => [r.date, r.account, r.mode, r.ref, Math.max(r.value, 0), Math.max(-r.value, 0)])}
      />
      <select aria-label="Filter sale and purchase registers" value={type} onChange={(e) => set(e.target.value)}>
        <option value="All">All sales &amp; purchases</option>
        <option value="GST">GST · Yes</option>
        <option value="NON_GST">GST · No</option>
        <option value="UNKNOWN">Unclassified purchases</option>
      </select>
      <details>
        <summary>Customer payment receipts · print &amp; allocation</summary>
        {d.partyPayments.filter(dated).map((r) => (
          <details key={r.id}>
            <summary>
              {r.date} · {r.partyName} · {fmtINR(r.amount)}
            </summary>
            <Report
              company={company}
              title={'Payment receipt · ' + r.id}
              headers={['Date', 'Party', 'Mode', 'Received ₹']}
              rows={[[r.date, r.partyName, r.mode, r.amount]]}
              summary={[
                r.note,
                ...(r.allocations || []).map((a) => a.billNumber + ' ' + fmtINR(a.amount)),
                r.openingApplied ? 'Opening balance ' + fmtINR(r.openingApplied) : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              slip
            />
          </details>
        ))}
      </details>
      <Report
        company={company}
        title="Sales register"
        headers={['Date', 'Bill', 'Customer', 'GST', 'Tax ₹', 'Total ₹', 'Credit ₹', 'Due now ₹']}
        rows={sales.map((b) => [
          b.date,
          b.billNumber,
          b.partyName,
          b.billType === 'GST' ? 'Yes' : 'No',
          b.totalTaxAmt,
          b.grandTotal,
          sum(d.creditNotes, (r) => (r.status !== 'VOID' && r.origBillNumber === b.billNumber ? r.grandTotal : 0)),
          dueFor(d, b),
        ])}
      />
      <details>
        <summary>Supplier payments and balances</summary>
        <Report
          company={company}
          title="Supplier ledger"
          headers={['Supplier', 'Total receipts ₹', 'Paid at goods in ₹', 'Later payments ₹', 'Returns ₹', 'Current balance ₹']}
          rows={d.suppliers.map((s) => [
            s.name,
            sum(d.purchaseBills, (b) => (b.supplierId === s.id ? b.totalAmt : 0)),
            sum(d.purchaseBills, (b) => (b.supplierId === s.id ? b.paidAmt : 0)),
            sum(d.supplierPayments, (b) => (b.supplierId === s.id ? (b.kind === 'REFUND' ? -b.amount : b.amount) : 0)),
            sum(d.purchaseReturns, (b) => (b.supplierId === s.id ? b.total : 0)),
            s.payableBalance,
          ])}
          summary="Lifetime totals · current balance includes opening dues"
        />
      </details>
      <Report
        company={company}
        title="Purchase register"
        headers={['Date', 'GRN', 'Supplier', 'Document', 'Material', 'Qty', 'Unit', 'Tax ₹', 'Total ₹', 'Paid at receipt ₹']}
        rows={purchases.map((p) => [
          p.date,
          p.grnNumber,
          p.supplierName,
          [
            p.purchaseDetails?.documentType === 'GST_INVOICE' ? 'GST' : p.purchaseDetails?.documentType === 'INTERNAL_VOUCHER' ? 'Non-GST' : 'Review',
            p.purchaseDetails?.documentNumber,
          ]
            .filter(Boolean)
            .join(' · '),
          p.rawName,
          p.qty,
          p.unit,
          p.gstAmount ?? 'Unrecorded',
          p.totalAmt,
          p.paidAmt,
        ])}
      />
      <h3>Supplier return · debit note</h3>
      <p>Undried stock only. Freight stays on the original receipt. A negative payable represents supplier credit.</p>
      <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.returnPurchase(v), showToast)}>
        <select aria-label="Purchase receipt" required name="purchaseId">
          <option value="">Select receipt</option>
          {purchases
            .filter((p) => !p.drying && p.supplierId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.grnNumber} · {p.rawName} · {p.supplierName}
              </option>
            ))}
        </select>
        <input aria-label="Return quantity" required name="quantity" type="number" min=".01" step=".01" placeholder="Return quantity" />
        <input aria-label="Reason" required name="reason" placeholder="Reason" />
        <button>Post debit note</button>
      </form>
      <details>
        <summary>Receive a supplier refund</summary>
        <p>Leave unused credits on the supplier account or record cash actually received.</p>
        <form className="ops-form" onSubmit={(e) => submit(e, (v) => store.receiveSupplierRefund(v), showToast, 'Refund recorded')}>
          <select aria-label="Debit note" required name="returnId">
            <option value="">Debit note</option>
            {(d.purchaseReturns || [])
              .filter((n) => n.total > (n.refunded || 0) && d.suppliers.some((s) => s.id === n.supplierId && s.payableBalance < 0))
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.number} · {n.grn} · ₹{n.total - (n.refunded || 0)}
                </option>
              ))}
          </select>
          <input aria-label="Amount received" type="number" name="amount" required min="0.01" step="0.01" placeholder="Amount received" />
          <select name="mode" aria-label="Refund destination">
            {['Cash', 'Bank', 'UPI', 'Cheque'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <button>Receive refund</button>
        </form>
      </details>{' '}
      <Report
        company={company}
        title="Debit notes"
        headers={['Date', 'Reference', 'Receipt', 'Quantity', 'Tax ₹', 'Total ₹', 'Refunded ₹', 'Value variance ₹', 'Reason']}
        rows={(d.purchaseReturns || [])
          .filter(dated)
          .map((n) => [n.date, n.number, n.grn, n.qty, n.tax, n.total, n.refunded || 0, n.valuationVariance || 0, n.reason])}
      />
    </details>
  );
}

export function Briefing({ data, theme, go, compact = false }) {
  const [more, set] = useState(false);
  const plan = forecast(data);
  const { alerts, metrics, team, stock } = briefing(data);
  const slotAlert = metrics.length % 4 === 3 ? alerts[0] || null : null;
  const remainingAlerts = slotAlert ? alerts.slice(1) : alerts;
  const visibleAlerts = remainingAlerts.slice(0, compact ? 2 : more ? remainingAlerts.length : 6);
  return (
    <section className={`${panel(theme)} space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-black text-sm grow">Factory Briefing · {todayISO()}</h2>
        <button type="button" className="text-xs font-extrabold inline-flex items-center gap-1 text-amber-700 hover:underline cursor-pointer" onClick={() => (compact ? go('ceo') : set(!more))}>
          {compact ? 'Profit & Advice' : more ? 'Show priority only' : 'All actions'} <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
        {metrics.map(([label, value], i) => (
          <article key={label} className={['bg-emerald-700', 'bg-indigo-700', 'bg-sky-800', 'bg-amber-800'][i % 4] + ' text-white rounded-xl py-2.5 px-3.5 h-full flex flex-col justify-between min-w-0'}>
            <p className="text-[10px] font-bold uppercase tracking-wider opacity-85 truncate">{label}</p>
            <strong className="text-base sm:text-lg font-mono font-black tabular-nums break-words mt-0.5">{value}</strong>
          </article>
        ))}
        {metrics.length % 4 === 3 && (slotAlert ? (
          <button
            type="button"
            onClick={() => go(slotAlert[2])}
            className="bg-rose-700 hover:bg-rose-800 text-white rounded-xl py-2.5 px-3.5 h-full flex flex-col justify-between text-left cursor-pointer transition min-w-0"
          >
            <span className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase tracking-wider opacity-90">
              <span className="truncate">Action Needed</span>
              <ArrowUpRight className="shrink-0" size={13} />
            </span>
            <strong className="text-xs sm:text-sm font-black leading-snug line-clamp-2 mt-0.5">{slotAlert[0]}</strong>
          </button>
        ) : (
          <article className="bg-emerald-800 text-white rounded-xl py-2.5 px-3.5 h-full flex flex-col justify-between min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider opacity-85 truncate">Status</p>
            <strong className="text-xs sm:text-sm font-black flex items-center gap-1.5 mt-0.5">
              <CheckCircle2 size={15} className="shrink-0" /> All clear
            </strong>
          </article>
        ))}
      </div>
      {remainingAlerts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-stretch">
          {visibleAlerts.map(([title, detail, target], i) => {
            const isOddLast = visibleAlerts.length % 2 === 1 && i === visibleAlerts.length - 1;
            return (
              <button
                key={i}
                type="button"
                className={`${theme.subtleBg} ${isOddLast ? 'md:col-span-2' : ''} h-full text-left flex justify-between gap-3 items-center px-3.5 py-2.5 rounded-xl cursor-pointer hover:shadow-sm transition`}
                onClick={() => go(target)}
              >
                <span className="min-w-0">
                  <b className="text-xs block truncate">{title}</b>
                  <span className="block text-[11px] font-normal opacity-80 mt-0.5">{detail}</span>
                </span>
                <ArrowUpRight className="shrink-0 opacity-70" size={16} />
              </button>
            );
          })}
        </div>
      )}
      {remainingAlerts.length > (compact ? 2 : 6) && !more && (
        <button type="button" className="text-xs font-bold text-indigo-700 hover:underline cursor-pointer" onClick={() => (compact ? go('ceo') : set(true))}>
          Review all {alerts.length} items →
        </button>
      )}
      {!compact && (
        <>
          <details>
            <summary>काम कैसे करें? · Operator guide</summary>
            <ol className="list-decimal ml-5 space-y-2 leading-relaxed mt-2">
              <li>खरीद में Supplier और Raw Stock जोड़ें। माल आने पर GRN भरें। बिल पर GST है तो दर, दस्तावेज़ नंबर और भुगतान जाँचें।</li>
              <li>सुखाने पर Contractors → 1. Drying / Sorting में lot, सूखी मात्रा और कंपनी के labour hours दर्ज करें। Payroll में काम के घंटे और हाज़िरी अलग रखें।</li>
              <li>ठेकेदार को दिए हर item की slip बनाएँ। काम लौटने पर इस्तेमाल, वापसी और waste अलग भरें। बचा माल ठेकेदार के खाते में रहेगा।</li>
              <li>काम का rate, मंजूर pieces और खर्च मिलाएँ। QC approval से ही तैयार stock और मजदूरी जुड़ेंगे। मजदूरी में शामिल worker को दोबारा salary न दें।</li>
              <li>बिक्री का bill केवल एक बार बनाएँ। भेजते समय उसी bill से shipment बनाएँ। बिना बिक्री बाहर जा रहे माल के लिए अलग challan है।</li>
              <li>बकाया वसूली एक ही जगह दर्ज करें। Khata में मिली राशि पुराने खुले bills में पहले लगती है। Accounts में receipt और balance मिलाएँ।</li>
              <li>दिन के अंत में cash, bank, बाहर गया माल, pending jobs और अगले सात दिनों के भुगतान जाँचें।</li>
            </ol>
          </details>
          <p className="font-medium">
            7 days · payments {fmtINR(plan.commitments)} · expected collections {fmtINR(plan.expected)} ·{' '}
            {plan.known ? 'cash + bank ' + fmtINR(plan.cash + plan.bank) : 'opening or mode verification pending'}
          </p>
          <Report
            company={data.settings}
            title="Company material by location"
            headers={['Material', 'Unit', 'Godown', 'With contractors', 'Company total', 'Est. value ₹']}
            rows={stock}
          />
          <Report
            company={data.settings}
            title="Contractor performance · approved jobs"
            headers={['Contractor', 'Accepted', 'Rejected', 'Reject %', 'Labour ₹', 'Held stock ₹', 'Net balance ₹']}
            rows={team}
          />
          <p>Planning uses recorded quantities, average costs and dated bills. Review warnings against actual counts and agreed terms before acting.</p>
        </>
      )}
    </section>
  );
}
