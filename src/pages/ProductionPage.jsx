import {RegisterPagination,useRegisterPagination} from '../components/RegisterPagination.jsx';
import React, { useMemo, useState } from 'react';
import { Factory, Plus, Truck, Wallet, ArrowDownToLine, Layers, FileSpreadsheet, PackagePlus } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { Mode } from '../components/Operations.jsx';
import PriceComparison from '../components/PriceComparison';
import { AppModal, DataCard, DataTable, Field, KpiRow, ModalTrigger, PageHeader, StatusBadge, TabBar, themeOf } from '../components/ErpUI.jsx';
import { fmtINR, round2, todayISO } from '../utils/plywoodMath';
import { supplierBalances } from '../utils/finance.js';
import { orderStatus, purchaseComparables, receiptRates } from '../utils/purchasing';
import { analyzeSupplierComparison } from '../utils/ceoIntelligence';
import { receiptDateException } from '../utils/stockRateEntry';

function purchaseTotal(form, item) {
  const base = round2(Number(form.qty || 0) * Number(form.rate || item?.avgCost || 0) + Number(form.freight || 0));
  const gst = form.documentType === 'GST_INVOICE' ? round2((base * Number(form.gstRate ?? 18)) / 100) : 0;
  return round2(base + gst);
}

const poTone = (status) =>
  status === 'Received' ? 'emerald' : status === 'Part received' ? 'amber' : status === 'Closed' ? 'stone' : 'sky';

export default function ProductionPage({ controlledTab, onTabChange, data, theme, showToast }) {
  const t = themeOf(theme);
  const inputCls = `w-full px-3 py-2 rounded-xl text-xs ${t.inputBg}`;
  const btnPrimary = 'px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap';
  const btnTeal = 'px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap';
  const btnSubtle = `px-3 py-2 rounded-xl text-xs font-bold cursor-pointer transition whitespace-nowrap ${t.subtleBg} ${t.textSoft}`;

  const [localTab, setLocalTab] = useState('po');
  const tab = controlledTab || localTab;
  const setTab = onTabChange || setLocalTab; // 'po' | 'suppliers' | 'raw' | 'bills'
  const [search, setSearch] = useState('');

  // Modal state (only one modal open at a time)
  const [modal, setModal] = useState(null); // 'po' | 'buy' | 'inward' | 'supplier' | 'raw' | 'pay'
  const [modalError, setModalError] = useState('');

  // Forms
  const [poForm, setPoForm] = useState({ supplierId: '', date: todayISO() });
  const [poLines, setPoLines] = useState([{ rawId: '', qty: '100', rate: '0' }]);

  const [inwardItem, setInwardItem] = useState(null);
  const [inwardForm, setInwardForm] = useState({
    qty: '',
    rejectedQty: '0',
    rejectReason: '',
    rate: '',
    freight: '0',
    paidNow: '',
    paymentStatus: 'Credit',
    paymentMode: 'Bank',
    documentType: 'INTERNAL_VOUCHER',
    documentNumber: '',
    gstRate: '18',
    lotReference: '',
    grade: '',
    thickness: '',
    vehicleNo: '',
    broughtBy: '',
    date: todayISO(),
    supplierId: '',
    purchaseOrderId: '',
    expectedReceived: 0,
    earlyReceiptReason: '',
  });

  const [buyForm, setBuyForm] = useState({
    newMatMode: false,
    rawId: '',
    matName: '',
    matCategory: 'Fanthi',
    matUnit: 'CFT',
    matMinQty: '0',
    newSupMode: false,
    supplierId: '',
    supName: '',
    supPhone: '',
    supCity: '',
    qty: '',
    rate: '',
    date: todayISO(),
    paymentStatus: 'Credit',
    paymentMode: 'Bank',
    paidNow: '',
    documentType: 'INTERNAL_VOUCHER',
    documentNumber: '',
    gstRate: '18',
    freight: '0',
    rejectedQty: '0',
    rejectReason: '',
    vehicleNo: '',
    broughtBy: '',
    lotReference: '',
    grade: '',
    thickness: '',
  });

  const [newSup, setNewSup] = useState({ name: '', phone: '', city: '', category: 'Timber Logs', payableBalance: '0' });
  const [newRaw, setNewRaw] = useState({ name: '', category: 'Fanthi', unit: 'CFT', stockQty: '', minQty: '0', avgCost: '', supplier: '' });
  const [paySup, setPaySup] = useState(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMode, setPayMode] = useState('Bank');

  const closeModal = () => {
    setModal(null);
    setModalError('');
    setInwardItem(null);
    setPaySup(null);
  };

  // Derived summaries
  const pos = data.purchaseOrders || [];
  const rawList = data.rawMaterials || [];
  const supList = data.suppliers || [];
  const billsList = data.purchaseBills || [];
  const openPosCount = pos.filter((o) => !['Received', 'Closed'].includes(orderStatus(o))).length;
  const lowRawCount = rawList.filter((r) => Number(r.stockQty || 0) <= Number(r.minQty || 0)).length;
  const supBal = supplierBalances(supList);
  const poDiffCount = billsList.filter((b) => b.poVariance && (Math.abs(Number(b.poVariance.rateDiff || 0)) > 0.01 || Number(b.poVariance.pendingAfter || 0) > 0)).length;

  const q = search.trim().toLowerCase();
  const filteredPos = useMemo(
    () =>
      pos.filter((o) =>
        !q || [o.orderNumber, o.supplierName, orderStatus(o), ...(o.items || []).map((i) => i.rawName)].join(' ').toLowerCase().includes(q)
      ),
    [pos, q]
  );
  const filteredSuppliers = useMemo(
    () => supList.filter((s) => !q || [s.name, s.city, s.phone, s.category].join(' ').toLowerCase().includes(q)),
    [supList, q]
  );
  const filteredRaw = useMemo(
    () => rawList.filter((r) => !q || [r.name, r.category, r.unit, r.supplier].join(' ').toLowerCase().includes(q)),
    [rawList, q]
  );
  const filteredBills = useMemo(
    () =>
      billsList.filter((b) =>
        !q || [b.grnNumber, b.orderNumber, b.supplierName, b.rawName, b.vehicleNo, b.broughtBy].join(' ').toLowerCase().includes(q)
      ),
    [billsList, q]
  );

  const poPage = useRegisterPagination(filteredPos,q);
  const purchasePage = useRegisterPagination(filteredBills,q);
  // Openers
  const openCreatePo = () => {
    setModalError('');
    setPoForm({ supplierId: supList[0]?.id || '', date: todayISO() });
    const first = rawList[0];
    setPoLines([{ rawId: first?.id || '', qty: '100', rate: String(first?.avgCost || 0) }]);
    setModal('po');
  };

  const openQuickBuy = () => {
    setModalError('');
    const firstRaw = rawList[0];
    setBuyForm({
      newMatMode: !rawList.length,
      rawId: firstRaw?.id || '',
      matName: '',
      matCategory: 'Fanthi',
      matUnit: 'CFT',
      matMinQty: '0',
      newSupMode: !supList.length,
      supplierId: supList[0]?.id || '',
      supName: '',
      supPhone: '',
      supCity: '',
      qty: '',
      rate: firstRaw ? String(firstRaw.avgCost || '') : '',
      date: todayISO(),
      paymentStatus: 'Credit',
      paymentMode: 'Bank',
      paidNow: '',
      documentType: 'INTERNAL_VOUCHER',
      documentNumber: '',
      gstRate: '18',
      freight: '0',
      rejectedQty: '0',
      rejectReason: '',
      vehicleNo: '',
      broughtBy: '',
      lotReference: '',
      grade: '',
      thickness: '',
    });
    setModal('buy');
  };

  const openInward = (rawItem, order = null, line = null) => {
    setModalError('');
    setInwardItem(rawItem);
    const remaining = line ? round2(line.qty - line.receivedQty) : '';
    setInwardForm({
      qty: remaining ? String(remaining) : '',
      rejectedQty: '0',
      rejectReason: '',
      rate: String(line ? line.rate : rawItem.avgCost || 0),
      freight: '0',
      paidNow: '',
      paymentStatus: 'Credit',
      paymentMode: 'Bank',
      documentType: 'INTERNAL_VOUCHER',
      documentNumber: '',
      gstRate: '18',
      lotReference: '',
      grade: '',
      thickness: '',
      vehicleNo: '',
      broughtBy: '',
      date: todayISO(),
      supplierId: order ? order.supplierId : supList.find((s) => s.name === rawItem.supplier)?.id || '',
      purchaseOrderId: order?.id || '',
      expectedReceived: line ? line.receivedQty : 0,
      earlyReceiptReason: '',
    });
    setModal('inward');
  };

  // Active PO check in modal
  const activeReceiptOrder = pos.find((o) => o.id === inwardForm.purchaseOrderId);
  const activeReceiptLine = activeReceiptOrder?.items?.find((i) => i.rawId === inwardItem?.id);
  const isEarlyReceipt = Boolean(activeReceiptOrder?.date && inwardForm.date && inwardForm.date < activeReceiptOrder.date);

  // Handlers
  const submitPo = (e) => {
    e.preventDefault();
    try {
      const order = factoryStore.createPurchaseOrder({
        supplierId: poForm.supplierId,
        date: poForm.date,
        items: poLines.map((l) => ({ rawId: l.rawId, qty: Number(l.qty), rate: Number(l.rate) })),
      });
      closeModal();
      showToast(`${order.orderNumber} created for ${order.supplierName}.`);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const submitInward = (e) => {
    e.preventDefault();
    if (!inwardItem) return;
    try {
      const earlyReceiptReason = receiptDateException(inwardForm.date, activeReceiptOrder?.date, inwardForm.earlyReceiptReason);
      const total = purchaseTotal(inwardForm, inwardItem);
      if (inwardForm.paymentStatus === 'Partial' && (!(Number(inwardForm.paidNow) > 0) || Number(inwardForm.paidNow) >= total)) {
        throw Error('Enter a partial amount below the total.');
      }
      const qty = Number(inwardForm.qty || 0);
      const rejQty = Number(inwardForm.rejectedQty || 0);
      const grn = factoryStore.inwardRawMaterial({
        id: inwardItem.id,
        addQty: qty,
        rejectedQty: rejQty,
        rejectReason: inwardForm.rejectReason,
        unitCost: Number(inwardForm.rate || inwardItem.avgCost),
        freight: Number(inwardForm.freight || 0),
        paidNow: inwardForm.paymentStatus === 'Paid' ? total : inwardForm.paymentStatus === 'Partial' ? Number(inwardForm.paidNow) : 0,
        vehicleNo: inwardForm.vehicleNo,
        broughtBy: inwardForm.broughtBy,
        supplierId: inwardForm.supplierId,
        purchaseDetails: {
          gstRate: inwardForm.gstRate ?? 18,
          paymentMode: inwardForm.paymentMode || 'Bank',
          documentType: inwardForm.documentType || 'INTERNAL_VOUCHER',
          documentNumber: (inwardForm.documentNumber || '').trim(),
          lotReference: (inwardForm.lotReference || '').trim(),
          grade: (inwardForm.grade || '').trim(),
          thickness: (inwardForm.thickness || '').trim(),
        },
        date: inwardForm.date,
        earlyReceiptReason,
        ...(inwardForm.purchaseOrderId ? { purchaseOrderId: inwardForm.purchaseOrderId, expectedReceived: inwardForm.expectedReceived } : {}),
      });
      closeModal();
      showToast(`${grn.grnNumber} saved: +${qty} ${inwardItem.unit}${rejQty > 0 ? `, ${rejQty} rejected` : ''}.`);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const submitQuickBuy = (e) => {
    e.preventDefault();
    try {
      const qty = Number(buyForm.qty || 0);
      const rejQty = Number(buyForm.rejectedQty || 0);
      const rate = Number(buyForm.rate || 0);
      const freight = Number(buyForm.freight || 0);
      if (!(qty > 0) && !(rejQty > 0)) throw Error('Enter received quantity.');
      if (rate < 0 || Number.isNaN(rate)) throw Error('Enter a valid rate.');
      if (freight < 0 || Number.isNaN(freight)) throw Error('Enter a valid freight amount.');
      if (buyForm.documentType === 'GST_INVOICE' && !buyForm.documentNumber.trim()) throw Error('Enter GST invoice number.');
      const subtotal = qty * rate;
      const gstAmt = buyForm.documentType === 'GST_INVOICE' ? subtotal * (Number(buyForm.gstRate || 0) / 100) : 0;
      const totalAmt = round2(subtotal + gstAmt + freight);
      if (buyForm.paymentStatus === 'Partial' && (!(Number(buyForm.paidNow) > 0) || Number(buyForm.paidNow) >= totalAmt)) {
        throw Error('Enter a partial amount below the total.');
      }

      if (buyForm.newSupMode) {
        if (!buyForm.supName.trim()) throw Error('Enter supplier name.');
        const digits = String(buyForm.supPhone || '').replace(/[^0-9]/g, '').replace(/^91(?=\d{10}$)/, '');
        if (!/^\+?[\d ()-]+$/.test(String(buyForm.supPhone || '').trim()) || !/^[6-9]\d{9}$/.test(digits) || /^(\d)\1{9}$/.test(digits)) {
          throw Error('Enter a valid 10-digit supplier mobile number.');
        }
        if (supList.some((s) => String(s.phone || '').replace(/[^0-9]/g, '').replace(/^91(?=\d{10}$)/, '') === digits)) {
          throw Error('This supplier mobile is already registered. Select from the list.');
        }
      }

      let rawObj = null;
      if (buyForm.newMatMode) {
        if (!buyForm.matName.trim()) throw Error('Enter material name.');
        if (!buyForm.matUnit.trim()) throw Error('Enter unit (e.g. CFT, Sheets, KG, PCS).');
        if (
          rawList.some(
            (r) =>
              String(r.name || '').toLowerCase() === buyForm.matName.trim().toLowerCase() &&
              String(r.unit || '').toLowerCase() === buyForm.matUnit.trim().toLowerCase()
          )
        ) {
          throw Error('Material and unit already exist. Pick from the list.');
        }
      } else {
        rawObj = rawList.find((r) => r.id === buyForm.rawId);
        if (!rawObj) throw Error('Select a raw material or click + New Material.');
      }

      let supplierId = buyForm.supplierId;
      let supplierName = supList.find((s) => s.id === supplierId)?.name || 'Local Supplier';
      if (buyForm.newSupMode) {
        factoryStore.addSupplier({
          name: buyForm.supName.trim(),
          phone: buyForm.supPhone.trim(),
          city: buyForm.supCity.trim(),
          category: buyForm.newMatMode ? buyForm.matCategory.trim() || 'Raw Material' : rawObj?.category || 'Raw Material',
          payableBalance: 0,
        });
        const createdSup = factoryStore.getState().suppliers[0];
        supplierId = createdSup.id;
        supplierName = createdSup.name;
      }

      let targetRawId = rawObj?.id;
      let targetRawName = rawObj?.name;
      let targetRawUnit = rawObj?.unit;
      if (buyForm.newMatMode) {
        factoryStore.addRawMaterial({
          name: buyForm.matName.trim(),
          category: buyForm.matCategory.trim() || 'Timber',
          unit: buyForm.matUnit.trim(),
          stockQty: 0,
          minQty: Math.max(0, Number(buyForm.matMinQty || 0)),
          avgCost: rate,
          supplier: supplierName,
        });
        const createdRaw = factoryStore.getState().rawMaterials[0];
        targetRawId = createdRaw.id;
        targetRawName = createdRaw.name;
        targetRawUnit = createdRaw.unit;
      }

      const paidNow = buyForm.paymentStatus === 'Paid' ? totalAmt : buyForm.paymentStatus === 'Partial' ? Number(buyForm.paidNow) : 0;
      factoryStore.inwardRawMaterial({
        id: targetRawId,
        addQty: qty,
        rejectedQty: rejQty,
        rejectReason: buyForm.rejectReason,
        unitCost: rate,
        freight,
        paidNow,
        vehicleNo: buyForm.vehicleNo,
        broughtBy: buyForm.broughtBy,
        date: buyForm.date,
        supplierId: supplierId || undefined,
        purchaseDetails: {
          gstRate: buyForm.documentType === 'GST_INVOICE' ? Number(buyForm.gstRate || 0) : 0,
          paymentMode: buyForm.paymentMode || 'Bank',
          documentType: buyForm.documentType || 'INTERNAL_VOUCHER',
          documentNumber: buyForm.documentNumber.trim(),
          lotReference: buyForm.lotReference.trim(),
          grade: buyForm.grade.trim(),
          thickness: buyForm.thickness.trim(),
        },
      });
      closeModal();
      showToast(`Saved: +${qty} ${targetRawUnit} ${targetRawName} added to raw stock.`);
    } catch (err) {
      setModalError(err.message);
    }
  };

  const submitSupplier = (e) => {
    e.preventDefault();
    try {
      factoryStore.addSupplier(newSup);
      setNewSup({ name: '', phone: '', city: '', category: 'Timber Logs', payableBalance: '0' });
      closeModal();
      showToast('Supplier added.');
    } catch (err) {
      setModalError(err.message);
    }
  };

  const submitRaw = (e) => {
    e.preventDefault();
    try {
      factoryStore.addRawMaterial(newRaw);
      setNewRaw({ name: '', category: 'Fanthi', unit: 'CFT', stockQty: '', minQty: '0', avgCost: '', supplier: supList[0]?.name || '' });
      closeModal();
      showToast('Raw material added.');
    } catch (err) {
      setModalError(err.message);
    }
  };

  const submitPay = (e) => {
    e.preventDefault();
    if (!paySup) return;
    try {
      factoryStore.paySupplier({ supplierId: paySup.id, mode: payMode, amount: Number(payAmt) });
      showToast(`Paid ${fmtINR(payAmt)} to ${paySup.name}.`);
      closeModal();
    } catch (err) {
      setModalError(err.message);
    }
  };

  const quickTotal = round2(
    Number(buyForm.qty || 0) * Number(buyForm.rate || 0) * (1 + (buyForm.documentType === 'GST_INVOICE' ? Number(buyForm.gstRate || 0) / 100 : 0)) +
      Number(buyForm.freight || 0)
  );

  return (
    <div className="space-y-4 animate-enter">
      <PageHeader
        icon={Factory}
        iconCls="bg-emerald-100 text-emerald-700"
        title="Purchase & Raw Material"
        subtitle="Create PO, collect delivered stock, manage suppliers, and track PO vs bill differences."
        theme={theme}
        actions={
          <>
            <button type="button" onClick={openQuickBuy} className={btnPrimary}>
              <PackagePlus className="w-4 h-4" /> Direct Purchase
            </button>
            <button type="button" onClick={openCreatePo} className={btnTeal}>
              <Plus className="w-4 h-4" /> Create PO
            </button>
          </>
        }
        tabs={
          <TabBar
            theme={theme}
            active={tab}
            onChange={(next) => {
              setTab(next);
              setSearch('');
            }}
            accentCls="bg-emerald-600 text-white shadow-sm"
            items={[
              { id: 'po', label: 'Purchase Orders', count: openPosCount || pos.length },
              { id: 'suppliers', label: 'Suppliers', count: supList.length },
              { id: 'raw', label: 'Raw Stock', count: rawList.length },
              { id: 'bills', label: 'Bills History', count: billsList.length },
            ]}
          />
        }
      />

      <KpiRow
        theme={theme}
        items={[
          { label: 'Open POs', value: openPosCount, hint: `${pos.length} total orders`, tone: 'teal' },
          { label: 'Supplier Payable', value: fmtINR(supBal.payable), hint: supBal.receivable > 0 ? `Refund due ${fmtINR(supBal.receivable)}` : `${supList.length} suppliers`, tone: 'orange', valueCls: supBal.payable > 0 ? 'text-orange-600' : 'text-emerald-600' },
          { label: 'Raw Stock Items', value: rawList.length, hint: lowRawCount > 0 ? `${lowRawCount} low stock alert` : 'All stock healthy', tone: lowRawCount > 0 ? 'rose' : 'emerald' },
          { label: 'PO Diff Bills', value: poDiffCount, hint: `${billsList.length} received bills`, tone: poDiffCount > 0 ? 'amber' : 'sky' },
        ]}
      />

      {/* TAB 1: PURCHASE ORDERS */}
      {tab === 'po' && (
        <DataCard
          theme={theme}
          title="Purchase Orders (Order → Collect → Stock)"
          subtitle="Stock and supplier balance update only when you click Receive."
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search PO, supplier, item..."
          toolbar={
            <button type="button" onClick={openCreatePo} className={btnTeal}>
              <Layers className="w-3.5 h-3.5" /> + New PO
            </button>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[760px]"
            emptyText="No purchase orders yet. Click Create PO to place your first raw material order."
            headers={[
              { label: 'PO No / Date' },
              { label: 'Supplier' },
              { label: 'Items Ordered & Pending' },
              { label: 'Order Value', align: 'right' },
              { label: 'Status', align: 'center' },
              { label: 'Action', align: 'right' },
            ]}
            rows={poPage.rows.map((order) => {
              const status = orderStatus(order);
              const totalVal = round2((order.items || []).reduce((s, i) => s + Number(i.qty || 0) * Number(i.rate || 0), 0));
              const open = !['Received', 'Closed'].includes(status);
              return (
                <tr key={order.id} className={t.tableRowHover}>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <div className="font-mono font-black text-teal-700">{order.orderNumber}</div>
                    <div className={`text-[10px] ${t.textMuted}`}>{order.date}</div>
                  </td>
                  <td className="px-3.5 py-2.5 font-bold whitespace-nowrap">{order.supplierName}</td>
                  <td className="px-3.5 py-2.5">
                    <div className="space-y-1">
                      {(order.items || []).map((line) => {
                        const rem = round2(Number(line.qty) - Number(line.receivedQty));
                        const rawItem = rawList.find((r) => r.id === line.rawId);
                        return (
                          <div key={line.rawId} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <strong className={t.textMain}>{line.rawName}</strong>{' '}
                              <span className={`font-mono text-[11px] ${t.textMuted}`}>
                                {line.receivedQty}/{line.qty} {line.unit} @ {fmtINR(line.rate)}
                                {rem > 0 ? ` · ${rem} left` : ''}
                                {Number(line.rejectedQty || 0) > 0 ? ` · ${line.rejectedQty} rej` : ''}
                              </span>
                            </span>
                            {open && rem > 0 && rawItem && (
                              <button
                                type="button"
                                onClick={() => openInward(rawItem, order, line)}
                                className="px-2 py-0.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[10px] font-bold cursor-pointer"
                              >
                                Receive
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-black tabular-nums whitespace-nowrap">{fmtINR(totalVal)}</td>
                  <td className="px-3.5 py-2.5 text-center">
                    <StatusBadge tone={poTone(status)}>{status}</StatusBadge>
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    {open ? (
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            factoryStore.cancelPurchaseOrder(order.id);
                            showToast(`${order.orderNumber} closed.`);
                          } catch (err) {
                            showToast(err.message, true);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 text-[11px] font-bold cursor-pointer"
                      >
                        Close PO
                      </button>
                    ) : (
                      <span className={`text-[10px] ${t.textMuted}`}>Done</span>
                    )}
                  </td>
                </tr>
              );
            })}
          />
        <RegisterPagination pagination={poPage} theme={theme} />
        </DataCard>
      )}

      {/* TAB 2: SUPPLIERS */}
      {tab === 'suppliers' && (
        <DataCard
          theme={theme}
          title="Suppliers Directory"
          subtitle="Track payable balances and record supplier payments."
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search supplier, city, phone..."
          toolbar={
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setNewSup({ name: '', phone: '', city: '', category: 'Timber Logs', payableBalance: '0' });
                setModal('supplier');
              }}
              className="px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5" /> + Add Supplier
            </button>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[660px]"
            emptyText="No suppliers added yet. Click + Add Supplier."
            headers={[
              { label: 'Supplier' },
              { label: 'Category' },
              { label: 'City & Mobile' },
              { label: 'Balance', align: 'right' },
              { label: 'Status', align: 'center' },
              { label: 'Action', align: 'right' },
            ]}
            rows={filteredSuppliers.map((s) => (
              <tr key={s.id} className={t.tableRowHover}>
                <td className="px-3.5 py-2.5 font-black whitespace-nowrap">{s.name}</td>
                <td className="px-3.5 py-2.5">
                  <StatusBadge tone="orange">{s.category || 'Raw Material'}</StatusBadge>
                </td>
                <td className={`px-3.5 py-2.5 font-mono text-[11px] ${t.textSoft}`}>
                  {[s.city, s.phone].filter(Boolean).join(' · ') || '—'}
                </td>
                <td className={`px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${s.payableBalance > 0 ? 'text-orange-600' : 'text-emerald-600'}`}>
                  {fmtINR(Math.abs(s.payableBalance || 0))}
                </td>
                <td className="px-3.5 py-2.5 text-center">
                  <StatusBadge tone={s.payableBalance > 0 ? 'amber' : s.payableBalance < 0 ? 'sky' : 'emerald'}>
                    {s.payableBalance > 0 ? 'Payable' : s.payableBalance < 0 ? 'Refund Due' : 'Settled'}
                  </StatusBadge>
                </td>
                <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                  {s.payableBalance > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setModalError('');
                        setPaySup(s);
                        setPayAmt(String(s.payableBalance));
                        setPayMode('Bank');
                        setModal('pay');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wallet className="w-3 h-3" /> Pay Due
                    </button>
                  ) : (
                    <span className={`text-[10px] ${t.textMuted}`}>—</span>
                  )}
                </td>
              </tr>
            ))}
          />
        </DataCard>
      )}

      {/* TAB 3: RAW STOCK */}
      {tab === 'raw' && (
        <DataCard
          theme={theme}
          title="Raw Material Stock"
          subtitle="Live stock quantities with custom units and reorder alerts."
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search raw item, unit..."
          toolbar={
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setNewRaw({ name: '', category: 'Fanthi', unit: 'CFT', stockQty: '', minQty: '0', avgCost: '', supplier: supList[0]?.name || '' });
                setModal('raw');
              }}
              className={btnTeal}
            >
              <Plus className="w-3.5 h-3.5" /> + Add Material
            </button>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[700px]"
            emptyText="No raw materials added yet. Click + Add Material or Direct Purchase."
            headers={[
              { label: 'Material' },
              { label: 'Category' },
              { label: 'Stock Qty', align: 'right' },
              { label: 'Avg Rate', align: 'right' },
              { label: 'Default Supplier' },
              { label: 'Status', align: 'center' },
              { label: 'Action', align: 'right' },
            ]}
            rows={filteredRaw.map((rm) => {
              const isLow = Number(rm.stockQty || 0) <= Number(rm.minQty || 0);
              return (
                <tr key={rm.id} className={t.tableRowHover}>
                  <td className="px-3.5 py-2.5 font-black whitespace-nowrap">{rm.name}</td>
                  <td className="px-3.5 py-2.5">
                    <StatusBadge tone="teal">{rm.category}</StatusBadge>
                  </td>
                  <td className={`px-3.5 py-2.5 text-right font-mono font-black tabular-nums whitespace-nowrap ${isLow ? 'text-rose-600' : t.textMain}`}>
                    {Number(rm.stockQty || 0).toLocaleString('en-IN')} <span className="font-normal opacity-75">{rm.unit}</span>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtINR(rm.avgCost)}/{rm.unit}
                  </td>
                  <td className={`px-3.5 py-2.5 ${t.textSoft}`}>{rm.supplier || '—'}</td>
                  <td className="px-3.5 py-2.5 text-center">
                    <StatusBadge tone={isLow ? 'rose' : 'emerald'}>{isLow ? `Low (min ${rm.minQty})` : 'OK'}</StatusBadge>
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openInward(rm)}
                      className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowDownToLine className="w-3 h-3" /> Receive
                    </button>
                  </td>
                </tr>
              );
            })}
          />
        </DataCard>
      )}

      {/* TAB 4: BILLS HISTORY */}
      {tab === 'bills' && (
        <DataCard
          theme={theme}
          title="Purchase Bills & PO Match History"
          subtitle="Shows driver, vehicle, rejected qty, drying loss, and PO vs Bill differences."
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search GRN, PO, driver, vehicle..."
          toolbar={
            <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${t.textMuted}`}>
              <FileSpreadsheet className="w-3.5 h-3.5" /> {filteredBills.length} bills
            </span>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[820px]"
            emptyText="No purchase bills received yet."
            headers={[
              { label: 'Bill / PO / Date' },
              { label: 'Supplier & Item' },
              { label: 'Driver & Vehicle' },
              { label: 'Qty & Reject', align: 'right' },
              { label: 'Rate & PO Diff', align: 'right' },
              { label: 'Total / Credit', align: 'right' },
            ]}
            rows={purchasePage.rows.map((b) => (
              <tr key={b.id} className={t.tableRowHover}>
                <td className="px-3.5 py-2.5 whitespace-nowrap">
                  <div className="font-mono font-black text-teal-700">{b.grnNumber}</div>
                  <div className={`text-[10px] ${t.textMuted}`}>
                    {b.orderNumber ? `${b.orderNumber} · ` : ''}
                    {b.date}
                  </div>
                </td>
                <td className="px-3.5 py-2.5">
                  <div className="font-bold">{b.rawName}</div>
                  <div className={`text-[10px] ${t.textMuted}`}>{b.supplierName}</div>
                </td>
                <td className="px-3.5 py-2.5">
                  <div className={`font-semibold ${t.textSoft}`}>{b.broughtBy || '—'}</div>
                  <div className={`text-[10px] font-mono ${t.textMuted}`}>{b.vehicleNo || ''}</div>
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  <div className="font-bold">
                    {b.qty} {b.unit}
                  </div>
                  {Number(b.rejectedQty || 0) > 0 && <div className="text-[10px] text-rose-600 font-bold">Rej: {b.rejectedQty}</div>}
                  {b.drying && <div className="text-[10px] text-amber-700">Dry loss: {b.drying.lossQty}</div>}
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  <div>
                    @{fmtINR(b.rate)} <span className={`text-[10px] ${t.textMuted}`}>+Fr {fmtINR(b.freight)}</span>
                  </div>
                  {b.poVariance && Math.abs(Number(b.poVariance.rateDiff || 0)) > 0.01 && (
                    <StatusBadge tone={b.poVariance.rateDiff > 0 ? 'rose' : 'emerald'}>
                      PO {fmtINR(b.poVariance.orderedRate)} ({b.poVariance.rateDiff > 0 ? '+' : ''}
                      {fmtINR(b.poVariance.valueDiff)})
                    </StatusBadge>
                  )}
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  <div className="font-black">{fmtINR(b.totalAmt)}</div>
                  <div className={`text-[10px] font-bold ${b.creditAmt > 0 ? 'text-orange-600' : 'text-emerald-600'}`}>
                    {b.creditAmt > 0 ? `Credit: ${fmtINR(b.creditAmt)}` : 'Paid'}
                  </div>
                </td>
              </tr>
            ))}
          />
        <RegisterPagination pagination={purchasePage} theme={theme} />
        </DataCard>
      )}

      {/* MODAL 1: CREATE PO */}
      <AppModal
        open={modal === 'po'}
        title="Create Purchase Order (PO)"
        subtitle="Order booking only — stock updates when you receive goods."
        theme={theme}
        maxWidth="max-w-2xl"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitPo}
        footer={
          <>
            <button type="button" onClick={closeModal} className={btnSubtle}>
              Cancel
            </button>
            <button type="submit" className={btnTeal}>
              Save PO
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Supplier">
            <select
              required
              value={poForm.supplierId}
              onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })}
              className={inputCls}
            >
              <option value="">Select supplier</option>
              {supList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.city ? ` (${s.city})` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="PO Date">
            <input type="date" required value={poForm.date} onChange={(e) => setPoForm({ ...poForm, date: e.target.value })} className={inputCls} />
          </Field>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider opacity-75">Order Items</span>
            <button
              type="button"
              onClick={() => setPoLines([...poLines, { rawId: rawList[0]?.id || '', qty: '100', rate: String(rawList[0]?.avgCost || 0) }])}
              className="text-[11px] font-extrabold text-teal-700 cursor-pointer"
            >
              + Add Item Row
            </button>
          </div>
          {poLines.map((line, idx) => (
            <div key={idx} className={`grid grid-cols-12 gap-2 items-end rounded-xl p-2.5 ${t.subtleBg}`}>
              <Field label={`Item #${idx + 1}`} className="col-span-12 sm:col-span-6">
                <select
                  required
                  value={line.rawId}
                  onChange={(e) => {
                    const rm = rawList.find((r) => r.id === e.target.value);
                    setPoLines(poLines.map((l, i) => (i === idx ? { ...l, rawId: e.target.value, rate: String(rm?.avgCost || 0) } : l)));
                  }}
                  className={inputCls}
                >
                  <option value="">Select material</option>
                  {rawList.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.unit})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Qty" className="col-span-5 sm:col-span-2">
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={line.qty}
                  onChange={(e) => setPoLines(poLines.map((l, i) => (i === idx ? { ...l, qty: e.target.value } : l)))}
                  className={`${inputCls} font-mono`}
                />
              </Field>
              <Field label="Rate ₹" className="col-span-5 sm:col-span-3">
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={line.rate}
                  onChange={(e) => setPoLines(poLines.map((l, i) => (i === idx ? { ...l, rate: e.target.value } : l)))}
                  className={`${inputCls} font-mono`}
                />
              </Field>
              <div className="col-span-2 sm:col-span-1 text-right pb-2">
                {poLines.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPoLines(poLines.filter((_, i) => i !== idx))}
                    className="text-rose-600 font-bold text-xs cursor-pointer"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {!supList.length || !rawList.length ? (
          <p className="text-[11px] text-amber-700 font-semibold">Tip: Use Direct Purchase to add a new material &amp; supplier in one step.</p>
        ) : null}
      </AppModal>

      {/* MODAL 2: RECEIVE PO / GRN */}
      <AppModal
        open={modal === 'inward' && Boolean(inwardItem)}
        title={activeReceiptOrder ? `Receive Against ${activeReceiptOrder.orderNumber}` : 'Receive Raw Material'}
        subtitle={inwardItem ? `${inwardItem.name} · Unit: ${inwardItem.unit}` : ''}
        theme={theme}
        maxWidth="max-w-2xl"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitInward}
        footer={
          <>
            <span className="mr-auto font-black text-emerald-700 text-xs">
              Total: {fmtINR(purchaseTotal(inwardForm, inwardItem))}
            </span>
            <button type="button" onClick={closeModal} className={btnSubtle}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Receipt &amp; Add Stock
            </button>
          </>
        }
      >
        {activeReceiptLine && inwardItem && (() => {
          const pendingBefore = round2(Number(activeReceiptLine.qty || 0) - Number(activeReceiptLine.receivedQty || 0));
          const recvQty = Number(inwardForm.qty || 0);
          const billRate = Number(inwardForm.rate || 0);
          const rateDiff = round2(billRate - Number(activeReceiptLine.rate || 0));
          const pendingAfter = round2(pendingBefore - recvQty);
          return (
            <div className={`rounded-xl border p-3 text-[11px] space-y-1 ${Math.abs(rateDiff) > 0.01 || pendingAfter > 0 ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'}`}>
              <div className="font-black">PO vs Bill Check · {activeReceiptOrder.orderNumber}</div>
              <div>
                Pending: <strong>{pendingBefore} {inwardItem.unit}</strong> · Receiving: <strong>{recvQty}</strong>
                {pendingAfter > 0 ? ` (${pendingAfter} will remain pending)` : ' (Full delivery)'}
              </div>
              <div>
                PO Rate: <strong>{fmtINR(activeReceiptLine.rate)}</strong> · Bill Rate: <strong>{fmtINR(billRate)}</strong>
                {Math.abs(rateDiff) > 0.01 && (
                  <strong className={rateDiff > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                    {' '}({rateDiff > 0 ? '+' : ''}{fmtINR(rateDiff)}/{inwardItem.unit} · total {rateDiff > 0 ? '+' : ''}{fmtINR(round2(rateDiff * recvQty))})
                  </strong>
                )}
              </div>
            </div>
          );
        })()}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Receipt Date">
            <input type="date" required max={todayISO()} value={inwardForm.date} onChange={(e) => setInwardForm({ ...inwardForm, date: e.target.value, earlyReceiptReason: '' })} className={inputCls} />
          </Field>
          <Field label="Supplier" className="sm:col-span-2">
            <select disabled={Boolean(inwardForm.purchaseOrderId)} value={inwardForm.supplierId} onChange={(e) => setInwardForm({ ...inwardForm, supplierId: e.target.value })} className={inputCls}>
              <option value="">Default material supplier</option>
              {supList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {isEarlyReceipt && (
          <Field label="Reason for Early Receipt (before PO date)">
            <input required value={inwardForm.earlyReceiptReason} onChange={(e) => setInwardForm({ ...inwardForm, earlyReceiptReason: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-amber-400 bg-amber-50 text-amber-950 text-xs" />
          </Field>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label={`Accepted Qty (${inwardItem?.unit || ''})`}>
            <input type="number" min="0" step="any" required value={inwardForm.qty} onChange={(e) => setInwardForm({ ...inwardForm, qty: e.target.value })} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Bill Rate ₹">
            <input type="number" min="0" step="any" required value={inwardForm.rate} onChange={(e) => setInwardForm({ ...inwardForm, rate: e.target.value })} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Rejected Qty">
            <input type="number" min="0" step="any" value={inwardForm.rejectedQty} onChange={(e) => setInwardForm({ ...inwardForm, rejectedQty: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Freight ₹">
            <input type="number" min="0" step="any" value={inwardForm.freight} onChange={(e) => setInwardForm({ ...inwardForm, freight: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Brought By / Driver">
            <input type="text" placeholder="Person / driver name" value={inwardForm.broughtBy} onChange={(e) => setInwardForm({ ...inwardForm, broughtBy: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Vehicle No.">
            <input type="text" placeholder="UP-32-XX" value={inwardForm.vehicleNo} onChange={(e) => setInwardForm({ ...inwardForm, vehicleNo: e.target.value })} className={`${inputCls} font-mono uppercase`} />
          </Field>
          <Field label="Reject Reason">
            <input type="text" placeholder="Moisture / cracks" value={inwardForm.rejectReason} onChange={(e) => setInwardForm({ ...inwardForm, rejectReason: e.target.value })} className={inputCls} />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Payment">
            <select value={inwardForm.paymentStatus} onChange={(e) => setInwardForm({ ...inwardForm, paymentStatus: e.target.value, paidNow: '' })} className={inputCls}>
              <option>Credit</option>
              <option>Partial</option>
              <option>Paid</option>
            </select>
          </Field>
          <Field label="Paid Via">
            <select disabled={inwardForm.paymentStatus === 'Credit'} value={inwardForm.paymentMode} onChange={(e) => setInwardForm({ ...inwardForm, paymentMode: e.target.value })} className={inputCls}>
              <option>Bank</option>
              <option>Cash</option>
              <option>UPI</option>
              <option>Cheque</option>
            </select>
          </Field>
          <Field label="Paid Now ₹">
            <input
              type="number"
              min="0"
              step="0.01"
              disabled={inwardForm.paymentStatus !== 'Partial'}
              value={inwardForm.paymentStatus === 'Paid' ? purchaseTotal(inwardForm, inwardItem) : inwardForm.paymentStatus === 'Partial' ? inwardForm.paidNow : 0}
              onChange={(e) => setInwardForm({ ...inwardForm, paidNow: e.target.value })}
              className={`${inputCls} font-mono`}
            />
          </Field>
        </div>

        <ModalTrigger
          theme={theme}
          label="More Details (GST Bill, Lot, Grade, Supplier Comparison)"
          title="More Purchase Details"
          maxWidth="max-w-2xl"
          buttonCls={`w-full justify-between px-3 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center ${t.subtleBg} ${t.textSoft}`}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <Field label="Document Type" className="col-span-2">
                <select value={inwardForm.documentType} onChange={(e) => setInwardForm({ ...inwardForm, documentType: e.target.value })} className={inputCls}>
                  <option value="INTERNAL_VOUCHER">Non-GST Bill</option>
                  <option value="GST_INVOICE">GST Tax Invoice</option>
                </select>
              </Field>
              <Field label="Bill / Invoice No." className="col-span-2">
                <input type="text" required={inwardForm.documentType === 'GST_INVOICE'} value={inwardForm.documentNumber} onChange={(e) => setInwardForm({ ...inwardForm, documentNumber: e.target.value })} className={inputCls} />
              </Field>
              {inwardForm.documentType === 'GST_INVOICE' && (
                <Field label="GST %">
                  <input type="number" min="0" max="100" step="0.01" value={inwardForm.gstRate} onChange={(e) => setInwardForm({ ...inwardForm, gstRate: e.target.value })} className={inputCls} />
                </Field>
              )}
              <Field label="Lot Ref">
                <input type="text" value={inwardForm.lotReference} onChange={(e) => setInwardForm({ ...inwardForm, lotReference: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Grade">
                <input type="text" value={inwardForm.grade} onChange={(e) => setInwardForm({ ...inwardForm, grade: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Thickness">
                <input type="text" value={inwardForm.thickness} onChange={(e) => setInwardForm({ ...inwardForm, thickness: e.target.value })} className={inputCls} />
              </Field>
            </div>
            {inwardItem && (() => {
              const spec = { rawId: inwardItem.id, unit: inwardItem.unit, grade: inwardForm.grade, thickness: inwardForm.thickness };
              const intel = analyzeSupplierComparison(billsList, spec, inwardForm);
              const comparable = purchaseComparables(billsList, spec);
              const supplier = supList.find((s) => s.id === inwardForm.supplierId);
              const same = comparable.filter((b) => supplier && b.supplierId === supplier.id);
              return (
                <PriceComparison
                  kind="Purchase"
                  unit={inwardItem.unit}
                  value={inwardForm.rate}
                  effectiveValue={intel.current.landed ?? undefined}
                  supplierIntel={intel}
                  entries={same.map((b) => ({ ...b, reference: b.grnNumber, party: b.supplierName, effectiveRate: receiptRates(b).landed }))}
                />
              );
            })()}
          </div>
        </ModalTrigger>
      </AppModal>

      {/* MODAL 3: ONE-STEP DIRECT PURCHASE */}
      <AppModal
        open={modal === 'buy'}
        title="Direct Purchase (to Raw Stock)"
        subtitle="Pick or add a new material (custom unit) and supplier in one step."
        theme={theme}
        maxWidth="max-w-2xl"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitQuickBuy}
        footer={
          <>
            <span className="mr-auto font-black text-emerald-700 text-xs">Total: {fmtINR(quickTotal)}</span>
            <button type="button" onClick={closeModal} className={btnSubtle}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Save Purchase
            </button>
          </>
        }
      >
        <div className={`rounded-xl p-3 space-y-2.5 ${t.subtleBg}`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black">1. Material &amp; Unit</span>
            <button type="button" onClick={() => setBuyForm((p) => ({ ...p, newMatMode: !p.newMatMode }))} className="text-[11px] font-extrabold text-emerald-700 underline cursor-pointer">
              {buyForm.newMatMode ? 'Select existing' : '+ New Material & Unit'}
            </button>
          </div>
          {!buyForm.newMatMode ? (
            <select
              required
              value={buyForm.rawId}
              onChange={(e) => {
                const rm = rawList.find((r) => r.id === e.target.value);
                setBuyForm((p) => ({ ...p, rawId: e.target.value, rate: rm ? String(rm.avgCost || '') : p.rate }));
              }}
              className={inputCls}
            >
              <option value="">Select raw material</option>
              {rawList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.stockQty} {r.unit})
                </option>
              ))}
            </select>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Field label="Material Name" className="sm:col-span-3">
                <input required type="text" placeholder="Poplar Fanthi, Core, Face, Glue..." value={buyForm.matName} onChange={(e) => setBuyForm((p) => ({ ...p, matName: e.target.value }))} className={inputCls} />
              </Field>
              <Field label="Category">
                <input list="erp-raw-cats" value={buyForm.matCategory} onChange={(e) => setBuyForm((p) => ({ ...p, matCategory: e.target.value }))} className={inputCls} />
              </Field>
              <Field label="Custom Unit">
                <input required list="erp-raw-units" placeholder="CFT, KG, PCS..." value={buyForm.matUnit} onChange={(e) => setBuyForm((p) => ({ ...p, matUnit: e.target.value }))} className={`${inputCls} font-bold`} />
              </Field>
              <Field label="Low Stock Alert">
                <input type="number" min="0" step="any" value={buyForm.matMinQty} onChange={(e) => setBuyForm((p) => ({ ...p, matMinQty: e.target.value }))} className={`${inputCls} font-mono`} />
              </Field>
              <datalist id="erp-raw-cats">
                {['Fanthi', 'Core Veneer', 'Face Veneer', 'Timber', 'Glue / Chemical', 'Fuel', 'Packaging', 'Other'].map((x) => <option key={x} value={x} />)}
              </datalist>
              <datalist id="erp-raw-units">
                {['CFT', 'Ghan Foot', 'Sq.Ft', 'KG', 'Ltr', 'Litre', 'Sheets', 'PCS', 'Bundle', 'Ton', 'Bag', 'Drum'].map((x) => <option key={x} value={x} />)}
              </datalist>
            </div>
          )}
        </div>

        <div className={`rounded-xl p-3 space-y-2.5 ${t.subtleBg}`}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black">2. Supplier</span>
            <button type="button" onClick={() => setBuyForm((p) => ({ ...p, newSupMode: !p.newSupMode }))} className="text-[11px] font-extrabold text-orange-700 underline cursor-pointer">
              {buyForm.newSupMode ? 'Select existing' : '+ New Supplier'}
            </button>
          </div>
          {!buyForm.newSupMode ? (
            <select value={buyForm.supplierId} onChange={(e) => setBuyForm((p) => ({ ...p, supplierId: e.target.value }))} className={inputCls}>
              <option value="">Default / local supplier</option>
              {supList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.city ? ` (${s.city})` : ''}
                </option>
              ))}
            </select>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Field label="Supplier Name">
                <input required type="text" value={buyForm.supName} onChange={(e) => setBuyForm((p) => ({ ...p, supName: e.target.value }))} className={inputCls} />
              </Field>
              <Field label="10-Digit Mobile">
                <input required type="tel" value={buyForm.supPhone} onChange={(e) => setBuyForm((p) => ({ ...p, supPhone: e.target.value }))} className={inputCls} />
              </Field>
              <Field label="City">
                <input type="text" value={buyForm.supCity} onChange={(e) => setBuyForm((p) => ({ ...p, supCity: e.target.value }))} className={inputCls} />
              </Field>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Field label="Date">
            <input type="date" required max={todayISO()} value={buyForm.date} onChange={(e) => setBuyForm((p) => ({ ...p, date: e.target.value }))} className={inputCls} />
          </Field>
          <Field label="Qty">
            <input type="number" min="0" step="any" required value={buyForm.qty} onChange={(e) => setBuyForm((p) => ({ ...p, qty: e.target.value }))} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Rate ₹">
            <input type="number" min="0" step="any" required value={buyForm.rate} onChange={(e) => setBuyForm((p) => ({ ...p, rate: e.target.value }))} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Payment">
            <select value={buyForm.paymentStatus} onChange={(e) => setBuyForm((p) => ({ ...p, paymentStatus: e.target.value, paidNow: '' }))} className={inputCls}>
              <option value="Credit">Credit</option>
              <option value="Paid">Paid</option>
              <option value="Partial">Partial</option>
            </select>
          </Field>
        </div>

        {buyForm.paymentStatus !== 'Credit' && (
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Paid Via">
              <select value={buyForm.paymentMode} onChange={(e) => setBuyForm((p) => ({ ...p, paymentMode: e.target.value }))} className={inputCls}>
                <option>Bank</option>
                <option>Cash</option>
                <option>UPI</option>
                <option>Cheque</option>
              </select>
            </Field>
            {buyForm.paymentStatus === 'Partial' && (
              <Field label="Paid Now ₹">
                <input required type="number" min="0.01" step="0.01" value={buyForm.paidNow} onChange={(e) => setBuyForm((p) => ({ ...p, paidNow: e.target.value }))} className={`${inputCls} font-mono`} />
              </Field>
            )}
          </div>
        )}

        <ModalTrigger
          theme={theme}
          label="More Details (Driver, Vehicle, Freight, Reject, GST Bill)"
          title="Additional Purchase Details"
          maxWidth="max-w-xl"
          buttonCls={`w-full justify-between px-3 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center ${t.subtleBg} ${t.textSoft}`}
        >
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Field label="Brought By / Driver">
              <input type="text" value={buyForm.broughtBy} onChange={(e) => setBuyForm((p) => ({ ...p, broughtBy: e.target.value }))} className={inputCls} />
            </Field>
            <Field label="Vehicle No.">
              <input type="text" value={buyForm.vehicleNo} onChange={(e) => setBuyForm((p) => ({ ...p, vehicleNo: e.target.value }))} className={`${inputCls} uppercase font-mono`} />
            </Field>
            <Field label="Freight ₹">
              <input type="number" min="0" step="any" value={buyForm.freight} onChange={(e) => setBuyForm((p) => ({ ...p, freight: e.target.value }))} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="Rejected Qty">
              <input type="number" min="0" step="any" value={buyForm.rejectedQty} onChange={(e) => setBuyForm((p) => ({ ...p, rejectedQty: e.target.value }))} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="Bill Type">
              <select value={buyForm.documentType} onChange={(e) => setBuyForm((p) => ({ ...p, documentType: e.target.value }))} className={inputCls}>
                <option value="INTERNAL_VOUCHER">Non-GST</option>
                <option value="GST_INVOICE">GST Invoice</option>
              </select>
            </Field>
            <Field label="Bill No.">
              <input type="text" value={buyForm.documentNumber} onChange={(e) => setBuyForm((p) => ({ ...p, documentNumber: e.target.value }))} className={inputCls} />
            </Field>
            {buyForm.documentType === 'GST_INVOICE' && (
              <Field label="GST %">
                <input type="number" min="0" max="100" step="0.01" value={buyForm.gstRate} onChange={(e) => setBuyForm((p) => ({ ...p, gstRate: e.target.value }))} className={inputCls} />
              </Field>
            )}
            <Field label="Reject Reason">
              <input type="text" value={buyForm.rejectReason} onChange={(e) => setBuyForm((p) => ({ ...p, rejectReason: e.target.value }))} className={inputCls} />
            </Field>
            <Field label="Grade / Thickness">
              <input type="text" value={buyForm.grade} onChange={(e) => setBuyForm((p) => ({ ...p, grade: e.target.value }))} className={inputCls} />
            </Field>
          </div>
        </ModalTrigger>
      </AppModal>

      {/* MODAL 4: ADD SUPPLIER */}
      <AppModal
        open={modal === 'supplier'}
        title="Add Supplier"
        theme={theme}
        maxWidth="max-w-md"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitSupplier}
        footer={
          <>
            <button type="button" onClick={closeModal} className={btnSubtle}>
              Cancel
            </button>
            <button type="submit" className="px-3.5 py-2 rounded-xl bg-orange-600 text-white text-xs font-extrabold cursor-pointer">
              Save Supplier
            </button>
          </>
        }
      >
        <Field label="Supplier Firm Name">
          <input required type="text" value={newSup.name} onChange={(e) => setNewSup({ ...newSup, name: e.target.value })} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="10-Digit Mobile">
            <input required type="tel" value={newSup.phone} onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })} className={inputCls} />
          </Field>
          <Field label="City">
            <input type="text" value={newSup.city} onChange={(e) => setNewSup({ ...newSup, city: e.target.value })} className={inputCls} />
          </Field>
        </div>
        <Field label="Category">
          <input type="text" value={newSup.category} onChange={(e) => setNewSup({ ...newSup, category: e.target.value })} className={inputCls} />
        </Field>
      </AppModal>

      {/* MODAL 5: ADD RAW MATERIAL */}
      <AppModal
        open={modal === 'raw'}
        title="Add Raw Material"
        theme={theme}
        maxWidth="max-w-md"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitRaw}
        footer={
          <>
            <button type="button" onClick={closeModal} className={btnSubtle}>
              Cancel
            </button>
            <button type="submit" className={btnTeal}>
              Save Material
            </button>
          </>
        }
      >
        <Field label="Material Name">
          <input required type="text" value={newRaw.name} onChange={(e) => setNewRaw({ ...newRaw, name: e.target.value })} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Category">
            <input type="text" value={newRaw.category} onChange={(e) => setNewRaw({ ...newRaw, category: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Unit (CFT, KG, PCS...)">
            <input required type="text" value={newRaw.unit} onChange={(e) => setNewRaw({ ...newRaw, unit: e.target.value })} className={inputCls} />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Opening Qty">
            <input required type="number" min="0" step="any" value={newRaw.stockQty} onChange={(e) => setNewRaw({ ...newRaw, stockQty: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Low Alert">
            <input type="number" min="0" step="any" value={newRaw.minQty} onChange={(e) => setNewRaw({ ...newRaw, minQty: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Rate ₹">
            <input required type="number" min="0" step="any" value={newRaw.avgCost} onChange={(e) => setNewRaw({ ...newRaw, avgCost: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
        </div>
        <Field label="Default Supplier">
          <input type="text" value={newRaw.supplier} onChange={(e) => setNewRaw({ ...newRaw, supplier: e.target.value })} className={inputCls} />
        </Field>
      </AppModal>

      {/* MODAL 6: PAY SUPPLIER */}
      <AppModal
        open={modal === 'pay' && Boolean(paySup)}
        title={`Pay Supplier — ${paySup?.name || ''}`}
        subtitle={`Current Payable: ${fmtINR(paySup?.payableBalance || 0)}`}
        theme={theme}
        maxWidth="max-w-sm"
        error={modalError}
        onClose={closeModal}
        onSubmit={submitPay}
        footer={
          <>
            <button type="button" onClick={closeModal} className={btnSubtle}>
              Cancel
            </button>
            <button type="submit" className={btnPrimary}>
              Record Payment
            </button>
          </>
        }
      >
        <Field label="Payment Mode">
          <Mode className={inputCls} value={payMode} onChange={(e) => setPayMode(e.target.value)} />
        </Field>
        <Field label="Amount ₹">
          <input type="number" min="0.01" max={paySup?.payableBalance} step="0.01" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className={`${inputCls} font-mono font-bold`} />
        </Field>
      </AppModal>
    </div>
  );
}
