import EntryDialog from '../components/EntryDialog.jsx';
import { Mode } from '../components/Operations.jsx';
function purchaseTotal(form, item) {
  const base = Math.round((Number(form.qty || 0) * Number(form.rate || item.avgCost || 0) + Number(form.freight || 0)) * 100) / 100;
  return Math.round((base + Math.round(base * (form.documentType === 'GST_INVOICE' ? Number(form.gstRate ?? 18) : 0)) / 100) * 100) / 100;
}
import React, { useEffect, useMemo, useState } from 'react';
import { Factory, Trees, Plus, ArrowDownToLine, Layers, Calculator, Truck, Wallet, Sparkles, Save, FileSpreadsheet } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import PriceComparison from '../components/PriceComparison';
import { fmtINR, round2, todayISO } from '../utils/plywoodMath';
import { supplierBalances } from '../utils/finance.js';
import { orderStatus, purchaseComparables, receiptRates } from '../utils/purchasing';
import { analyzeSupplierComparison } from '../utils/ceoIntelligence';
import { receiptDateException } from '../utils/stockRateEntry';

export default function ProductionPage({ data, theme, activeRole = 'OWNER', showToast }) {
  const [subTab, setSubTab] = useState('suppliers'); // 'suppliers' | 'raw' | 'bills'
  const [batchError, setBatchError] = useState('');
  const [supplierError, setSupplierError] = useState('');
  const [inwardModal, setInwardModal] = useState(null);
  const [inwardForm, setInwardForm] = useState({
    qty: '',
    rejectedQty: '0',
    rejectReason: '',
    rate: '',
    freight: '0',
    paidNow: '',
    vehicleNo: '',
    broughtBy: '',
    date: todayISO(),
    purchaseOrderId: '',
    expectedReceived: 0,
  });
  const [inwardError, setInwardError] = useState('');

  const [showAddPo, setShowAddPo] = useState(false);
  const [poForm, setPoForm] = useState({
    supplierId: data.suppliers?.[0]?.id || '',
    date: todayISO(),
  });
  const [poLines, setPoLines] = useState([{ rawId: data.rawMaterials?.[0]?.id || '', qty: '1000', rate: String(data.rawMaterials?.[0]?.avgCost || 0) }]);
  const [poError, setPoError] = useState('');

  const [paySupModal, setPaySupModal] = useState(null);
  const [paymentChannel, setChannel] = useState('Bank');
  const [paySupAmt, setPaySupAmt] = useState('');
  const [showAddSup, setShowAddSup] = useState(false);
  const [newSup, setNewSup] = useState({ name: '', phone: '', city: '', category: 'Timber Logs', payableBalance: '0' });

  const [entryError, setEntryError] = useState('');
  const [showAddRaw, setShowAddRaw] = useState(false);
  const [newRaw, setNewRaw] = useState({
    name: '',
    category: 'Fanthi',
    unit: 'CFT',
    stockQty: '',
    minQty: '0',
    avgCost: '',
    supplier: data.suppliers?.[0]?.name || '',
  });

  const coreOptions = (data.rawMaterials || []).filter(
    (r) => String(r.category || '').toLowerCase().includes('core') || r.category === 'Timber' || /fanthi|फंठी/i.test(`${r.category || ''} ${r.name || ''}`)
  );
  const faceOptions = (data.rawMaterials || []).filter((r) => String(r.category || '').toLowerCase().includes('face') || String(r.category || '').toLowerCase().includes('core'));
  const glueOptions = (data.rawMaterials || []).filter((r) => String(r.category || '').toLowerCase().includes('glue'));

  useEffect(() => {
    if (!poForm.supplierId && (data.suppliers || []).length > 0) {
      setPoForm((prev) => ({ ...prev, supplierId: data.suppliers[0].id }));
    }
  }, [data.suppliers, poForm.supplierId]);

  useEffect(() => {
    if (data.rawMaterials.length > 0 && poLines.some((l) => !l.rawId)) {
      const first = data.rawMaterials[0];
      setPoLines((prev) => prev.map((l) => (l.rawId ? l : { ...l, rawId: first.id, rate: String(first.avgCost || 0) })));
    }
  }, [data.rawMaterials, poLines]);

  useEffect(() => {
    setBatchForm((prev) => {
      const next = { ...prev };
      let changed = false;
      if (!next.productId && data.finishedProducts.length > 0) {
        next.productId = data.finishedProducts[0].id;
        changed = true;
      }
      const defaultRaw = data.rawMaterials[0]?.id || '';
      if (!next.coreId && (coreOptions[0]?.id || defaultRaw)) {
        next.coreId = coreOptions[0]?.id || defaultRaw;
        changed = true;
      }
      if (!next.faceId && (faceOptions[0]?.id || defaultRaw)) {
        next.faceId = faceOptions[0]?.id || defaultRaw;
        changed = true;
      }
      if (!next.glueId && (glueOptions[0]?.id || defaultRaw)) {
        next.glueId = glueOptions[0]?.id || defaultRaw;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [data.finishedProducts, data.rawMaterials]);

  const [batchForm, setBatchForm] = useState({
    date: todayISO(),
    shift: 'Day Shift',
    machine: 'Hot Press #1 (12-Daylight)',
    productId: data.finishedProducts[0]?.id || '',
    bGradeProductId: (data.finishedProducts || []).find((p) => String(p.name || '').toLowerCase().includes('b-grade'))?.id || '',
    coreId: coreOptions[0]?.id || data.rawMaterials[0]?.id || '',
    coreUsed: '',
    faceId: faceOptions[0]?.id || data.rawMaterials[0]?.id || '',
    faceUsed: '',
    glueId: glueOptions[0]?.id || data.rawMaterials[0]?.id || '',
    glueUsedKg: '',
    powerFuelCost: '',
    labourOtCost: '',
    otherCost: '',
    aGradeSheets: '',
    bGradeSheets: '',
    scrapSheets: '',
    productionReference: '',
    duplicateReviewReason: '',

    supervisor: (data.employees || []).find((e) => String(e.role || '').toLowerCase().includes('supervisor'))?.name || 'Plant Supervisor',
  });

  const batchOverlap = factoryStore.productionBatchReview?.({ ...batchForm, bGradeProductId: Number(batchForm.bGradeSheets) > 0 ? batchForm.bGradeProductId : '' }) || [];

  // Apply Saved BOM Formula automatically for selected product & target sheet count
  const applyBomForProduct = (prodId, count, patch = {}) => {
    const recipe = data.bomRecipes?.[prodId],
      qty = Math.max(0, Number(count) || 0);
    const scaled = (rate) => (qty ? String(round2(Number(rate || 0) * qty)) : '');
    setBatchForm((prev) => ({
      ...prev,
      ...patch,
      productId: prodId,
      ...(prodId !== prev.productId ? { productionReference: '', duplicateReviewReason: '' } : {}),
      ...(recipe
        ? {
            coreUsed: scaled(recipe.corePerSheet),
            faceUsed: scaled(recipe.facePerSheet),
            glueUsedKg: scaled(recipe.glueKgPerSheet),
            coreId: recipe.coreId || prev.coreId,
            faceId: recipe.faceId || prev.faceId,
            glueId: recipe.glueId || prev.glueId,
            powerFuelCost: scaled(recipe.powerPerSheet ?? recipe.overheadPerSheet),
            labourOtCost: scaled(recipe.labourPerSheet),
            otherCost: '',
          }
        : prev.productId !== prodId
          ? { coreUsed: '', faceUsed: '', glueUsedKg: '', powerFuelCost: '', labourOtCost: '', otherCost: '' }
          : {}),
    }));
  };

  const handleSaveBomFromCurrent = () => {
    try {
      if (!(Number(batchForm.aGradeSheets) + Number(batchForm.bGradeSheets) > 0)) throw Error('Specify the number of pieces before saving a recipe.');
      const sheets = Math.max(1, Number(batchForm.aGradeSheets || 0) + Number(batchForm.bGradeSheets || 0));
      factoryStore.saveBomRecipe(batchForm.productId, {
        coreId: batchForm.coreId,
        faceId: batchForm.faceId,
        glueId: batchForm.glueId,
        powerPerSheet: Number(batchForm.powerFuelCost || 0) / sheets,
        labourPerSheet: Number(batchForm.labourOtCost || 0) / sheets,
        corePerSheet: Number(batchForm.coreUsed || 0) / sheets,
        facePerSheet: Number(batchForm.faceUsed || 0) / sheets,
        glueKgPerSheet: Number(batchForm.glueUsedKg || 0) / sheets,
        overheadPerSheet: (Number(batchForm.powerFuelCost || 0) + Number(batchForm.labourOtCost || 0)) / sheets,
      });
      showToast('BOM recipe updated for this product.');
    } catch (e) {
      setBatchError(e.message);
    }
  };

  const liveEstimate = useMemo(() => {
    const getCost = (id, qty) => {
      const rm = data.rawMaterials.find((r) => r.id === id);
      return Number(rm?.avgCost || 0) * Math.max(0, Number(qty || 0));
    };
    const combinedOther = round2(Math.max(0, Number(batchForm.powerFuelCost || 0)) + Math.max(0, Number(batchForm.labourOtCost || 0)));
    const total =
      getCost(batchForm.coreId, batchForm.coreUsed) +
      getCost(batchForm.faceId, batchForm.faceUsed) +
      getCost(batchForm.glueId, batchForm.glueUsedKg) +
      combinedOther;
    const usable = Math.max(1, Number(batchForm.aGradeSheets || 0) + (batchForm.bGradeProductId ? Number(batchForm.bGradeSheets || 0) : 0));
    return {
      totalBatchCost: round2(total),
      costPerSheet: Math.round(round2(total) / usable),
    };
  }, [batchForm, data.rawMaterials]);

  const handleLogBatch = (e) => {
    e.preventDefault();
    try {
      const combinedOther = round2(Math.max(0, Number(batchForm.powerFuelCost || 0)) + Math.max(0, Number(batchForm.labourOtCost || 0)));
      const created = factoryStore.logProductionBatch({
        ...batchForm,
        otherCost: combinedOther,
        machine: batchForm.machine,
        powerFuelCost: Number(batchForm.powerFuelCost || 0),
        labourOtCost: Number(batchForm.labourOtCost || 0),
      });
      setBatchError('');
      setBatchForm((p) => ({
        ...p,
        aGradeSheets: '',
        bGradeSheets: '',
        scrapSheets: '',
        coreUsed: '',
        faceUsed: '',
        glueUsedKg: '',
        powerFuelCost: '',
        labourOtCost: '',
        otherCost: '',
        productionReference: '',
        duplicateReviewReason: '',
      }));
      showToast(`Batch ${created.batchNo} logged! +${created.aGradeSheets} A-Grade added.`);
    } catch (error) {
      setBatchError(error.message || 'Could not save the batch. Please retry.');
    }
  };

  const handleConfirmInward = (e) => {
    e.preventDefault();
    if (!inwardModal) return;
    try {
      const earlyReceiptReason = receiptDateException(inwardForm.date, activeReceiptOrder?.date, inwardForm.earlyReceiptReason);
      if (inwardForm.paymentStatus === 'Partial' && (!(Number(inwardForm.paidNow) > 0) || Number(inwardForm.paidNow) >= purchaseTotal(inwardForm, inwardModal)))
        throw Error('Enter a partial amount below the total.');
      const addQty = Number(inwardForm.qty || 0);
      const rejQty = Number(inwardForm.rejectedQty || 0);
      const rate = Number(inwardForm.rate || inwardModal.avgCost);
      const freight = Number(inwardForm.freight || 0);
      const po = factoryStore.inwardRawMaterial({
        id: inwardModal.id,
        addQty,
        rejectedQty: rejQty,
        rejectReason: inwardForm.rejectReason,
        unitCost: rate,
        freight,
        paidNow:
          inwardForm.paymentStatus === 'Paid'
            ? purchaseTotal(inwardForm, inwardModal)
            : inwardForm.paymentStatus === 'Partial'
              ? Number(inwardForm.paidNow)
              : 0,
        vehicleNo: inwardForm.vehicleNo,
        broughtBy: inwardForm.broughtBy,
        supplierId: inwardForm.supplierId,
        purchaseDetails: {
          gstRate: inwardForm.gstRate ?? 18,
          paymentMode: inwardForm.paymentMode || 'Cash',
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
      setInwardError('');
      showToast(`GRN ${po.grnNumber}: +${addQty} accepted${rejQty > 0 ? `, ${rejQty} rejected` : ''} (${inwardModal.name})`);
      setInwardModal(null);
    } catch (error) {
      setInwardError(error.message);
    }
  };

  const handleCreatePo = (e) => {
    e.preventDefault();
    try {
      const order = factoryStore.createPurchaseOrder({
        supplierId: poForm.supplierId,
        date: poForm.date,
        items: poLines.map((l) => ({ rawId: l.rawId, qty: Number(l.qty), rate: Number(l.rate) })),
      });
      setPoError('');
      setShowAddPo(false);
      setPoLines([{ rawId: data.rawMaterials?.[0]?.id || '', qty: '1000', rate: String(data.rawMaterials?.[0]?.avgCost || 0) }]);
      showToast(`${order.orderNumber} created (${order.items.length} items) for ${order.supplierName}`);
    } catch (error) {
      setPoError(error.message);
    }
  };

  const [showQuickBuy, setShowQuickBuy] = useState(false);
  const [buyError, setBuyError] = useState('');
  const [buyForm, setBuyForm] = useState({
    newMatMode: false,
    rawId: data.rawMaterials?.[0]?.id || '',
    matName: '',
    matCategory: 'Timber',
    matUnit: 'CFT',
    matMinQty: '0',
    newSupMode: false,
    supplierId: data.suppliers?.[0]?.id || '',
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

  const openQuickBuy = () => {
    setBuyError('');
    setBuyForm((prev) => ({
      ...prev,
      newMatMode: !data.rawMaterials?.length,
      rawId: data.rawMaterials?.[0]?.id || '',
      newSupMode: !data.suppliers?.length,
      supplierId: data.suppliers?.[0]?.id || '',
      qty: '',
      rate: data.rawMaterials?.[0] ? String(data.rawMaterials[0].avgCost || '') : '',
      date: todayISO(),
      paymentStatus: 'Credit',
      paidNow: '',
      documentNumber: '',
      freight: '0',
      rejectedQty: '0',
      rejectReason: '',
      vehicleNo: '',
      broughtBy: '',
      lotReference: '',
      grade: '',
      thickness: '',
    }));
    setShowQuickBuy(true);
  };

  const handleQuickBuy = (e) => {
    e.preventDefault();
    try {
      const qty = Number(buyForm.qty || 0);
      const rejQty = Number(buyForm.rejectedQty || 0);
      const rate = Number(buyForm.rate || 0);
      const freight = Number(buyForm.freight || 0);
      if (!(qty > 0) && !(rejQty > 0)) throw Error('Enter received quantity.');
      if (rate < 0 || Number.isNaN(rate)) throw Error('Enter a valid rate.');
      if (freight < 0 || Number.isNaN(freight)) throw Error('Enter a valid freight amount.');
      if (buyForm.documentType === 'GST_INVOICE' && !buyForm.documentNumber.trim()) {
        throw Error('Enter the GST invoice bill number.');
      }
      const subtotal = qty * rate;
      const gstAmt = buyForm.documentType === 'GST_INVOICE' ? subtotal * (Number(buyForm.gstRate || 0) / 100) : 0;
      const totalAmt = round2(subtotal + gstAmt + freight);
      if (buyForm.paymentStatus === 'Partial' && (!(Number(buyForm.paidNow) > 0) || Number(buyForm.paidNow) >= totalAmt)) {
        throw Error('Enter a partial paid amount less than the total.');
      }

      if (buyForm.newSupMode) {
        if (!buyForm.supName.trim()) throw Error('Enter the supplier name.');
        const digits = String(buyForm.supPhone || '').replace(/[^0-9]/g, '').replace(/^91(?=\d{10}$)/, '');
        if (!/^\+?[\d ()-]+$/.test(String(buyForm.supPhone || '').trim()) || !/^[6-9]\d{9}$/.test(digits) || /^(\d)\1{9}$/.test(digits)) {
          throw Error('Enter a valid 10-digit supplier mobile number.');
        }
        if ((data.suppliers || []).some((s) => String(s.phone || '').replace(/[^0-9]/g, '').replace(/^91(?=\d{10}$)/, '') === digits)) {
          throw Error('This supplier phone is already registered. Select them from the list.');
        }
      }

      let rawObj = null;
      if (buyForm.newMatMode) {
        if (!buyForm.matName.trim()) throw Error('Enter the material name.');
        if (!buyForm.matUnit.trim()) throw Error('Enter a unit (e.g. CFT, Sheets, KG, PCS).');
        const dup = (data.rawMaterials || []).some(
          (r) =>
            r.name.toLowerCase() === buyForm.matName.trim().toLowerCase() &&
            r.unit.toLowerCase() === buyForm.matUnit.trim().toLowerCase()
        );
        if (dup) throw Error('This material and unit already exist. Select it from the list.');
      } else {
        rawObj = (data.rawMaterials || []).find((r) => r.id === buyForm.rawId);
        if (!rawObj) throw Error('Select a raw material or click + New Material.');
      }

      // All checks passed — now commit cleanly in deterministic sequence.
      let supplierId = buyForm.supplierId;
      let supplierName = (data.suppliers || []).find((s) => s.id === supplierId)?.name || 'Local Supplier';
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
      setBuyError('');
      setShowQuickBuy(false);
      showToast(`Saved: +${qty} ${targetRawUnit} ${targetRawName} added to raw stock.`);
    } catch (err) {
      setBuyError(err.message);
    }
  };

  const handleCreateRaw = (e) => {
    e.preventDefault();
    if (!newRaw.name.trim()) return setEntryError('Enter the material name.');
    try {
      factoryStore.addRawMaterial(newRaw);
      showToast(`Raw item "${newRaw.name}" added.`);
      setShowAddRaw(false);
      setNewRaw({ name: '', category: 'Fanthi', unit: 'CFT', stockQty: '', minQty: '0', avgCost: '', supplier: data.suppliers?.[0]?.name || '' });
    } catch (err) {
      setEntryError(err.message);
    }
  };

  const handlePaySupplier = (e) => {
    e.preventDefault();
    if (!paySupModal || Number(paySupAmt) <= 0) return;
    try {
      factoryStore.paySupplier({ supplierId: paySupModal.id, mode: paymentChannel, amount: Number(paySupAmt) });
      showToast(`Paid ${fmtINR(paySupAmt)} to ${paySupModal.name}`);
      setPaySupModal(null);
      setPaySupAmt('');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleAddSupplier = (e) => {
    e.preventDefault();
    try {
      factoryStore.addSupplier(newSup);
      setSupplierError('');
      showToast(`Supplier "${newSup.name}" added.`);
      setShowAddSup(false);
      setNewSup({ name: '', phone: '', city: '', category: 'Timber Logs', payableBalance: '0' });
    } catch (error) {
      setSupplierError(error.message);
    }
  };

  const activeRecipe = data.bomRecipes?.[batchForm.productId];
  const activeReceiptOrder = (data.purchaseOrders || []).find((order) => order.id === inwardForm.purchaseOrderId);
  const activeReceiptLine = activeReceiptOrder?.items?.find((item) => item.rawId === inwardModal?.id);
  const isEarlyReceipt = Boolean(activeReceiptOrder?.date && inwardForm.date && inwardForm.date < activeReceiptOrder.date);

  return (
    <div className="space-y-4 animate-enter">
      {/* Unified Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-2 rounded-xl bg-emerald-100 text-emerald-700 shrink-0">
            <Factory className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-black truncate ${theme.textMain}`}>Purchase &amp; Raw Material</h2>
            <p className={`text-[11px] truncate ${theme.textMuted}`}>Create PO, collect delivered goods into stock, and track differences.</p>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-emerald-950/10 border border-emerald-500/20 overflow-x-auto scrollbar-none shrink-0">
          {[
            { id: 'suppliers', label: '1. PO & Receive' },
            { id: 'raw', label: `2. Raw Stock (${data.rawMaterials.length})` },
            { id: 'bills', label: `3. Bills History (${(data.purchaseBills || []).length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition ${
                subTab === t.id ? 'bg-emerald-600 text-white shadow' : `${theme.textSoft} hover:bg-emerald-500/10`
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Own Press tab intentionally removed — factory runs strictly via Purchase -> Drying -> Contractor */}
      {false && subTab === 'press' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleLogBatch}
            onChange={() => setBatchError('')}
            className={`lg:col-span-5 ${theme.cardBg} rounded-2xl p-4 space-y-3 border-t-4 border-t-emerald-600 text-xs`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
                <Layers className="w-4 h-4 text-emerald-600" /> Press Batch Entry
              </h3>
              <button
                type="button"
                onClick={handleSaveBomFromCurrent}
                className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                title="Save current ratio as standard BOM formula"
              >
                <Save className="w-3 h-3" /> Save BOM
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Date</label>
                <input
                  aria-label="Date"
                  type="date"
                  value={batchForm.date}
                  onChange={(e) => setBatchForm({ ...batchForm, date: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                  className={`w-full px-2 py-1.5 rounded-lg ${theme.inputBg}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Shift</label>
                <select
                  aria-label="Shift"
                  value={batchForm.shift}
                  onChange={(e) => setBatchForm({ ...batchForm, shift: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                  className={`w-full px-2 py-1.5 rounded-lg ${theme.inputBg}`}
                >
                  <option>Day Shift</option>
                  <option>Night Shift</option>
                </select>
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Machine / Press</label>
                <select
                  aria-label="Machine / Press"
                  value={batchForm.machine}
                  onChange={(e) => setBatchForm({ ...batchForm, machine: e.target.value, productionReference: '', duplicateReviewReason: '' })}
                  className={`w-full px-2 py-1.5 rounded-lg ${theme.inputBg}`}
                >
                  <option>Hot Press #1 (12-Daylight)</option>
                  <option>Hot Press #2 (15-Daylight)</option>
                  <option>Door Press #3</option>
                  <option>Core Composer &amp; Peeling</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Target A-Grade SKU</label>
                <select
                  aria-label="Target A-Grade SKU"
                  value={batchForm.productId}
                  onChange={(e) => applyBomForProduct(e.target.value, Number(batchForm.aGradeSheets || 0) + Number(batchForm.bGradeSheets || 0))}
                  className={`w-full px-2.5 py-1.5 rounded-lg font-semibold ${theme.inputBg}`}
                >
                  {data.finishedProducts.map((fp) => (
                    <option key={fp.id} value={fp.id}>
                      {fp.name} ({fp.thickness} • {fp.sizeId.replace('x', '×')})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>B-Grade Route</label>
                <select
                  aria-label="B-Grade Route"
                  value={batchForm.bGradeProductId}
                  onChange={(e) => setBatchForm({ ...batchForm, bGradeProductId: e.target.value })}
                  className={`w-full px-2.5 py-1.5 rounded-lg ${theme.inputBg}`}
                >
                  <option value="">Unstocked B · cost absorbed by A</option>
                  {data.finishedProducts.map((fp) => (
                    <option key={fp.id} value={fp.id}>
                      {fp.name} ({fp.thickness})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Output Counts + Instant BOM Auto-Calc */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-emerald-700 mb-1">A-Grade</label>
                <input
                  aria-label="A-Grade"
                  type="number"
                  min="0"
                  value={batchForm.aGradeSheets}
                  onChange={(e) => {
                    const nextA = e.target.value;
                    applyBomForProduct(batchForm.productId, Number(nextA) + Number(batchForm.bGradeSheets || 0), { aGradeSheets: nextA });
                  }}
                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono font-bold ${theme.inputBg}`}
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-amber-700 mb-1">B-Grade</label>
                <input
                  aria-label="B-Grade"
                  type="number"
                  min="0"
                  value={batchForm.bGradeSheets}
                  onChange={(e) =>
                    applyBomForProduct(batchForm.productId, Number(batchForm.aGradeSheets || 0) + Number(e.target.value), { bGradeSheets: e.target.value })
                  }
                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-rose-600 mb-1">Scrap</label>
                <input
                  aria-label="Scrap"
                  type="number"
                  min="0"
                  value={batchForm.scrapSheets}
                  onChange={(e) => setBatchForm({ ...batchForm, scrapSheets: e.target.value })}
                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                />
              </div>
            </div>

            {/* Raw Consumption with 1-Click BOM Auto-Fill */}
            <div className={`${theme.subtleBg} rounded-xl p-2.5 space-y-2`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase text-emerald-700">Raw Consumed</span>
                {activeRecipe && (
                  <button
                    type="button"
                    onClick={() => applyBomForProduct(batchForm.productId, Number(batchForm.aGradeSheets || 0) + Number(batchForm.bGradeSheets || 0))}
                    className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" /> Auto-Fill BOM
                  </button>
                )}
              </div>
              {[
                { keyId: 'coreId', keyQty: 'coreUsed', label: 'Core' },
                { keyId: 'faceId', keyQty: 'faceUsed', label: 'Face' },
                { keyId: 'glueId', keyQty: 'glueUsedKg', label: 'Glue' },
              ].map((row) => (
                <div key={row.keyId} className="flex items-center gap-2">
                  <select
                    aria-label={row.label + ' material'}
                    value={batchForm[row.keyId]}
                    onChange={(e) => setBatchForm({ ...batchForm, [row.keyId]: e.target.value })}
                    className={`flex-1 min-w-0 px-2 py-1.5 rounded-lg text-[11px] ${theme.inputBg}`}
                  >
                    {data.rawMaterials.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.stockQty} {r.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label={row.label + ' used'}
                    type="number"
                    min="0"
                    step="0.01"
                    value={batchForm[row.keyQty]}
                    onChange={(e) => setBatchForm({ ...batchForm, [row.keyQty]: e.target.value })}
                    className={`w-20 shrink-0 px-2 py-1.5 rounded-lg font-mono text-[11px] text-right ${theme.inputBg}`}
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Power / Fuel ₹</label>
                <input
                  aria-label="Power / Fuel ₹"
                  type="number"
                  min="0"
                  step="0.01"
                  value={batchForm.powerFuelCost}
                  onChange={(e) =>
                    setBatchForm({
                      ...batchForm,
                      powerFuelCost: e.target.value,
                      otherCost: String(Number(e.target.value || 0) + Number(batchForm.labourOtCost || 0)),
                    })
                  }
                  className={`w-full px-2 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Labour + OT ₹</label>
                <input
                  aria-label="Labour + OT ₹"
                  type="number"
                  min="0"
                  step="0.01"
                  value={batchForm.labourOtCost}
                  onChange={(e) =>
                    setBatchForm({
                      ...batchForm,
                      labourOtCost: e.target.value,
                      otherCost: String(Number(batchForm.powerFuelCost || 0) + Number(e.target.value || 0)),
                    })
                  }
                  className={`w-full px-2 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Supervisor</label>
                <input
                  aria-label="Supervisor"
                  type="text"
                  value={batchForm.supervisor}
                  onChange={(e) => setBatchForm({ ...batchForm, supervisor: e.target.value })}
                  className={`w-full px-2 py-1.5 rounded-lg ${theme.inputBg}`}
                />
              </div>
            </div>

            {batchOverlap.length > 0 && (
              <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
                <p role="alert" className="font-semibold">Possible double count: {batchOverlap.join(' ')} If this is that work, do not enter it again.</p>
                <input required className={`w-full rounded-lg p-2 ${theme.inputBg}`} aria-label="Separate production reference" placeholder="Distinct batch / lot / shift reference" value={batchForm.productionReference} onChange={(e) => setBatchForm({ ...batchForm, productionReference: e.target.value })} />
                <input required className={`w-full rounded-lg p-2 ${theme.inputBg}`} aria-label="Duplicate review reason" placeholder="Explain how this work is separate" value={batchForm.duplicateReviewReason} onChange={(e) => setBatchForm({ ...batchForm, duplicateReviewReason: e.target.value })} />
              </div>
            )}
            {batchError && (
              <p role="alert" className="rounded-lg bg-rose-100 px-3 py-2 font-semibold text-rose-900">
                {batchError}
              </p>
            )}
            <div className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[9px] font-bold uppercase text-emerald-100 flex items-center gap-1">
                  <Calculator className="w-3 h-3" /> Cost / Sheet
                </div>
                <div className="text-base font-black font-mono">{fmtINR(liveEstimate.costPerSheet)}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[9px] text-emerald-100">Batch Total</div>
                <div className="text-sm font-black font-mono">{fmtINR(liveEstimate.totalBatchCost)}</div>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase tracking-wider shadow cursor-pointer"
            >
              Complete Batch (+{batchForm.aGradeSheets || 0} A-Grade)
            </button>
          </form>

          {/* Press Batch Register */}
          <div className={`lg:col-span-7 ${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="px-4 py-3 border-b border-stone-200/70 flex items-center justify-between">
              <h3 className={`text-xs sm:text-sm font-black ${theme.textMain}`}>Press Batch Register</h3>
              <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                {data.productionBatches.length} Batches
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className={theme.tableHead}>
                  <tr>
                    <th className="px-3 py-2.5">Batch</th>
                    <th className="px-3 py-2.5">Product</th>
                    <th className="px-3 py-2.5 text-right">Output</th>
                    <th className="px-3 py-2.5 text-right">Cost / Sheet</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divideCls}`}>
                  {data.productionBatches.map((pb) => (
                    <tr key={pb.id} className={theme.tableRowHover}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-mono font-black text-emerald-700 block">{pb.batchNo}</span>
                        <span className={`text-[10px] ${theme.textMuted}`}>{pb.date}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className={`font-bold ${theme.textMain}`}>{pb.productName}</div>
                        <div className={`text-[10px] ${theme.textMuted}`}>
                          {pb.machine ? `${pb.machine} • ` : ''}
                          {pb.shift} • {pb.supervisor}
                          {pb.productionReference && <span> • Ref {pb.productionReference}</span>}
                          {pb.duplicateReview?.reason && <span className="block">Reviewed: {pb.duplicateReview.reason}</span>}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono">
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-black">+{pb.aGradeSheets} A</span>
                        <div className={`text-[10px] mt-0.5 ${theme.textMuted}`}>
                          {pb.bGradeSheets} B • {pb.scrapSheets} Scr
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono">
                        <div className={`font-black ${theme.textMain}`}>{fmtINR(pb.costPerSheet)}</div>
                        <div className={`text-[10px] ${theme.textMuted}`}>Tot: {fmtINR(pb.totalBatchCost)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: RAW STOCK */}
      {subTab === 'raw' && (
        <div className="space-y-3">
          <div className="flex justify-between items-center gap-2">
            <span className={`text-xs font-semibold truncate ${theme.textSoft}`}>Timber Logs, Veneers, Chemicals &amp; Fuel</span>
            <button
              type="button"
              onClick={() => {
                setEntryError('');
                setShowAddRaw(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-extrabold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Raw Item
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.rawMaterials.map((rm) => {
              const isLow = Number(rm.stockQty) <= Number(rm.minQty);
              const pct = Math.min(100, Math.round((Number(rm.stockQty) / Math.max(1, Number(rm.minQty) * 3)) * 100));
              return (
                <div key={rm.id} className={`${theme.cardBg} rounded-2xl p-3.5 space-y-2.5 border-l-4 ${isLow ? 'border-l-rose-500' : 'border-l-teal-500'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">{rm.category}</span>
                      <h4 className={`font-extrabold text-sm truncate mt-1 ${theme.textMain}`}>{rm.name}</h4>
                      <p className={`text-[10px] truncate ${theme.textMuted}`}>Supplier: {rm.supplier}</p>
                    </div>
                    <Trees className="w-4 h-4 text-teal-600 shrink-0" />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`text-lg font-black font-mono ${isLow ? 'text-rose-600' : theme.textMain}`}>
                      {Number(rm.stockQty).toLocaleString('en-IN')} <span className="text-xs">{rm.unit}</span>
                    </span>
                    <span className={`text-[11px] font-mono font-bold ${theme.textSoft}`}>
                      {fmtINR(rm.avgCost)}/{rm.unit}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-stone-200 overflow-hidden">
                    <div className={`h-full rounded-full ${isLow ? 'bg-rose-500' : 'bg-teal-500'}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10px] font-bold ${isLow ? 'text-rose-600' : theme.textMuted}`}>Min: {rm.minQty}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setInwardError('');
                        setInwardModal(rm);
                        setInwardForm({
                          qty: '',
                          rejectedQty: '0',
                          rejectReason: '',
                          supplierId: (data.suppliers || []).find((s) => s.name === rm.supplier)?.id || '',
                          rate: String(rm.avgCost),
                          freight: '0',
                          paidNow: '',
                          vehicleNo: '',
                          date: todayISO(),
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ArrowDownToLine className="w-3 h-3" /> Receive PO / GRN
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SUPPLIER LEDGER + PURCHASE BILLS REGISTER */}
      {subTab === 'suppliers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <span className={`text-xs font-bold ${theme.textSoft}`}>
              Total Payable to Suppliers:{' '}
              <strong className="font-mono text-orange-600">{fmtINR(supplierBalances(data.suppliers).payable)}</strong>
              <span className="block">Due back from suppliers: <strong className="font-mono text-emerald-600">{fmtINR(supplierBalances(data.suppliers).receivable)}</strong></span>
            </span>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPoError('');
                  setShowAddPo(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow"
              >
                <Plus className="w-4 h-4" /> Create PO
              </button>
              <button
                type="button"
                onClick={openQuickBuy}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Direct Purchase
              </button>
              <button
                type="button"
                onClick={() => setShowAddSup(true)}
                className="px-3 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5" /> Add Supplier
              </button>
            </div>
          </div>

          {/* Primary Purchase Orders Board */}
          <div className={`${theme.cardBg} rounded-2xl overflow-hidden border-t-4 border-t-teal-600`}>
            <div className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-black">
              <span className={`flex items-center gap-1.5 ${theme.textMain}`}>
                <Layers className="w-4 h-4 text-teal-600" /> Purchase Orders (Order → Collect / Receive → Stock)
              </span>
              <span className="text-[11px] font-mono font-bold text-teal-700">{(data.purchaseOrders || []).length} POs</span>
            </div>
            <div className={`border-t border-stone-200/70 divide-y ${theme.divideCls}`}>
              {!(data.purchaseOrders || []).length ? (
                <p className={`p-4 text-xs ${theme.textMuted}`}>No purchase orders yet. Create a PO to track partial deliveries and rejected goods.</p>
              ) : (
                (data.purchaseOrders || []).map((order) => {
                  const status = orderStatus(order);
                  return (
                    <div key={order.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-black text-teal-700">{order.orderNumber}</span>
                          <span className={`font-bold ${theme.textMain}`}>{order.supplierName}</span>
                          <span className={`text-[10px] ${theme.textMuted}`}>· {order.date}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              status === 'Received'
                                ? 'bg-emerald-100 text-emerald-800'
                                : status === 'Part received'
                                  ? 'bg-amber-100 text-amber-900'
                                  : status === 'Closed'
                                    ? 'bg-stone-200 text-stone-700'
                                    : 'bg-sky-100 text-sky-800'
                            }`}
                          >
                            {status}
                          </span>
                        </div>
                        {!['Received', 'Closed'].includes(status) && (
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
                            className="px-2.5 py-1 rounded-lg bg-stone-200 text-stone-800 text-[11px] font-bold cursor-pointer"
                          >
                            Close PO
                          </button>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {order.items.map((line) => {
                          const remaining = round2(line.qty - line.receivedQty);
                          const rawItem = data.rawMaterials.find((r) => r.id === line.rawId);
                          return (
                            <div key={line.rawId} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 ${theme.subtleBg}`}>
                              <div>
                                <span className={`font-bold ${theme.textMain}`}>{line.rawName}</span>
                                <span className={`ml-2 font-mono text-[11px] ${theme.textMuted}`}>
                                  Ordered {line.qty} {line.unit} · Accepted {line.receivedQty} · Pending {remaining}
                                  {Number(line.rejectedQty || 0) > 0 ? ` · Rejected ${line.rejectedQty}` : ''} @{fmtINR(line.rate)}
                                </span>
                              </div>
                              {!['Received', 'Closed'].includes(status) && remaining > 0 && rawItem && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInwardError('');
                                    setInwardModal(rawItem);
                                    setInwardForm({
                                      qty: String(remaining),
                                      rejectedQty: '0',
                                      rejectReason: '',
                                      rate: String(line.rate),
                                      freight: '0',
                                      paidNow: '',
                                      vehicleNo: '',
                                      date: todayISO(),
                                      purchaseOrderId: order.id,
                                      supplierId: order.supplierId,
                                      expectedReceived: line.receivedQty,
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Receive / Reject
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(data.suppliers || []).map((s) => (
              <div
                key={s.id}
                className={`${theme.cardBg} rounded-2xl p-4 flex items-center justify-between gap-3 border-l-4 ${s.payableBalance > 0 ? 'border-l-orange-500' : 'border-l-emerald-500'}`}
              >
                <div className="min-w-0">
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-orange-100 text-orange-900">{s.category}</span>
                  <h4 className={`font-black text-sm truncate mt-1 ${theme.textMain}`}>{s.name}</h4>
                  <div className={`text-[11px] truncate ${theme.textMuted}`}>
                    {s.city} • 📞 {s.phone}
                  </div>
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <div className={'text-[11px] ' + theme.textMuted}>{s.payableBalance > 0 ? 'Payable' : s.payableBalance < 0 ? 'Due back' : 'Settled'}</div>
                  <div className={`text-base font-black font-mono ${s.payableBalance > 0 ? 'text-orange-600' : 'text-emerald-600'}`}>
                    {fmtINR(Math.abs(s.payableBalance || 0))}
                  </div>
                  {s.payableBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaySupModal(s);
                        setPaySupAmt(String(s.payableBalance));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wallet className="w-3 h-3" /> Pay Due
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs font-semibold ${theme.textMuted}`}>Open the Bills History tab to inspect driver, vehicle, and PO rate differences.</span>
            <button type="button" onClick={() => setSubTab('bills')} className="text-xs font-black text-teal-700 underline cursor-pointer">
              View Bills History ({(data.purchaseBills || []).length})
            </button>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: PURCHASE BILLS REGISTER */}
      {subTab === 'bills' && (
          <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="px-4 py-2.5 border-b border-stone-200/70 flex items-center justify-between">
              <h3 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${theme.textMain}`}>
                <FileSpreadsheet className="w-4 h-4 text-teal-600" /> Purchase Bills &amp; PO Match Register
              </h3>
              <span className="text-[11px] font-mono font-bold text-teal-700">{(data.purchaseBills || []).length} Bills</span>
            </div>
            <p className={'px-4 pb-3 pt-2 text-xs ' + theme.textMuted}>
              Shows driver, vehicle, rejected qty, and PO vs Bill differences. Any difference also appears in Profit &amp; Advice.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className={theme.tableHead}>
                  <tr>
                    <th className="px-3 py-2.5">Bill / Date / Load</th>
                    <th className="px-3 py-2.5">Supplier &amp; Raw Item</th>
                    <th className="px-3 py-2.5 text-right">Qty &amp; Rate</th>
                    <th className="px-3 py-2.5 text-right">Total / Credit at receipt</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divideCls}`}>
                  {(data.purchaseBills || []).map((po) => (
                    <tr key={po.id} className={theme.tableRowHover}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-mono font-black text-teal-700 block">
                          {po.grnNumber} {po.orderNumber ? `· ${po.orderNumber}` : ''}
                        </span>
                        <span className={`text-[10px] block ${theme.textMuted}`}>
                          {po.date}{po.vehicleNo ? ` · ${po.vehicleNo}` : ''}
                        </span>
                        {po.broughtBy && <span className={`text-[10px] font-semibold block ${theme.textSoft}`}>Brought by: {po.broughtBy}</span>}
                        {po.earlyReceiptReason && <div className="text-[10px] whitespace-normal text-amber-700">Early receipt: {po.earlyReceiptReason}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className={`font-bold ${theme.textMain}`}>{po.rawName}</div>
                        <div className={`text-[10px] ${theme.textMuted}`}>{po.supplierName}</div>
                        {po.poVariance && Math.abs(Number(po.poVariance.rateDiff || 0)) > 0.01 && (
                          <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${po.poVariance.rateDiff > 0 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                            PO ₹{po.poVariance.orderedRate} → Bill ₹{po.poVariance.actualRate} ({po.poVariance.rateDiff > 0 ? '+' : ''}{fmtINR(po.poVariance.valueDiff)})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                        <div className={`font-bold ${theme.textMain}`}>
                          {po.qty} {po.unit}
                        </div>
                        <div className={`text-[10px] ${theme.textMuted}`}>
                          @{fmtINR(po.rate)} + Fr {fmtINR(po.freight)}
                        </div>
                        {Number(po.rejectedQty || 0) > 0 && (
                          <div className="text-[10px] font-bold text-rose-600">
                            Rejected: {po.rejectedQty} {po.unit}
                            {po.rejectReason ? ` (${po.rejectReason})` : ''}
                          </div>
                        )}
                        {po.drying && (
                          <div className="text-[10px] text-amber-700 whitespace-normal">
                            Drying loss: {po.drying.lossQty} {po.unit} · {po.drying.lossCost == null ? 'Cost not recorded' : `${fmtINR(po.drying.lossCost)} inventory loss (no extra cash expense)`}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                        <div className={`font-black ${theme.textMain}`}>{fmtINR(po.totalAmt)}</div>
                        <div className={`text-[10px] font-bold ${po.creditAmt > 0 ? 'text-orange-600' : 'text-emerald-600'}`}>
                          {po.creditAmt > 0 ? `Credit at receipt: ${fmtINR(po.creditAmt)}` : 'Paid at receipt'}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
      )}

      {showQuickBuy && (
        <EntryDialog
          id="quick-buy-title"
          theme={theme}
          title="Add Purchase (Direct to Raw Stock)"
          closeLabel="Close add purchase"
          onClose={() => setShowQuickBuy(false)}
          onSubmit={handleQuickBuy}
          onChange={() => setBuyError('')}
          error={buyError}
          submitLabel="Save Purchase & Add Stock"
        >
          {/* Material picker or inline new material */}
          <div className={`rounded-xl p-3 space-y-2 ${theme.subtleBg}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`font-black text-xs ${theme.textMain}`}>1. Material</span>
              <button
                type="button"
                onClick={() => setBuyForm((p) => ({ ...p, newMatMode: !p.newMatMode }))}
                className="text-[11px] font-extrabold text-emerald-700 underline cursor-pointer"
              >
                {buyForm.newMatMode ? 'Pick existing material' : '+ New Material & Unit'}
              </button>
            </div>
            {!buyForm.newMatMode ? (
              <select
                aria-label="Select raw material"
                className={`w-full px-3 py-2 rounded-xl font-semibold ${theme.inputBg}`}
                value={buyForm.rawId}
                onChange={(e) => {
                  const rm = (data.rawMaterials || []).find((r) => r.id === e.target.value);
                  setBuyForm((p) => ({ ...p, rawId: e.target.value, rate: rm ? String(rm.avgCost || '') : p.rate }));
                }}
                required
              >
                <option value="">Choose raw material</option>
                {(data.rawMaterials || []).map((rm) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.name} ({rm.stockQty} {rm.unit})
                  </option>
                ))}
              </select>
            ) : (
              <div className="space-y-2">
                <input
                  type="text"
                  required
                  placeholder="Material name (e.g. Poplar Fanthi, Face Veneer, Glue)"
                  value={buyForm.matName}
                  onChange={(e) => setBuyForm((p) => ({ ...p, matName: e.target.value }))}
                  className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    list="quick-raw-kinds"
                    placeholder="Category"
                    value={buyForm.matCategory}
                    onChange={(e) => setBuyForm((p) => ({ ...p, matCategory: e.target.value }))}
                    className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                  />
                  <input
                    type="text"
                    list="quick-raw-units"
                    required
                    placeholder="Unit (CFT, KG, PCS)"
                    value={buyForm.matUnit}
                    onChange={(e) => setBuyForm((p) => ({ ...p, matUnit: e.target.value }))}
                    className={`px-2.5 py-2 rounded-xl font-bold ${theme.inputBg}`}
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Low alert"
                    value={buyForm.matMinQty}
                    onChange={(e) => setBuyForm((p) => ({ ...p, matMinQty: e.target.value }))}
                    className={`px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
                  />
                </div>
                <datalist id="quick-raw-kinds">
                  {['Fanthi', 'Core Veneer', 'Face Veneer', 'Timber', 'Glue / Chemical', 'Fuel', 'Packaging', 'Other'].map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
                <datalist id="quick-raw-units">
                  {['CFT', 'Sheets', 'PCS', 'KG', 'Bundle', 'Litre', 'Ton', 'Sq.Ft', 'Bag', 'Drum'].map((x) => (
                    <option key={x} value={x} />
                  ))}
                </datalist>
              </div>
            )}
          </div>

          {/* Supplier picker or inline new supplier */}
          <div className={`rounded-xl p-3 space-y-2 ${theme.subtleBg}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={`font-black text-xs ${theme.textMain}`}>2. Supplier</span>
              <button
                type="button"
                onClick={() => setBuyForm((p) => ({ ...p, newSupMode: !p.newSupMode }))}
                className="text-[11px] font-extrabold text-orange-700 underline cursor-pointer"
              >
                {buyForm.newSupMode ? 'Pick existing supplier' : '+ New Supplier'}
              </button>
            </div>
            {!buyForm.newSupMode ? (
              <select
                aria-label="Supplier"
                className={`w-full px-3 py-2 rounded-xl font-semibold ${theme.inputBg}`}
                value={buyForm.supplierId}
                onChange={(e) => setBuyForm((p) => ({ ...p, supplierId: e.target.value }))}
              >
                <option value="">Default / local supplier</option>
                {(data.suppliers || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.city ? ` (${s.city})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Supplier name"
                  value={buyForm.supName}
                  onChange={(e) => setBuyForm((p) => ({ ...p, supName: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
                <input
                  type="tel"
                  required
                  inputMode="tel"
                  placeholder="10-digit mobile"
                  value={buyForm.supPhone}
                  onChange={(e) => setBuyForm((p) => ({ ...p, supPhone: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
                <input
                  type="text"
                  placeholder="City (optional)"
                  value={buyForm.supCity}
                  onChange={(e) => setBuyForm((p) => ({ ...p, supCity: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
              </div>
            )}
          </div>

          {/* Core purchase fields */}
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Date</span>
              <input
                type="date"
                required
                max={todayISO()}
                value={buyForm.date}
                onChange={(e) => setBuyForm((p) => ({ ...p, date: e.target.value }))}
                className={`w-full px-2 py-2 rounded-xl ${theme.inputBg}`}
              />
            </label>
            <label className="block">
              <span className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>
                Qty ({buyForm.newMatMode ? buyForm.matUnit || 'unit' : (data.rawMaterials || []).find((r) => r.id === buyForm.rawId)?.unit || 'unit'})
              </span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={buyForm.qty}
                onChange={(e) => setBuyForm((p) => ({ ...p, qty: e.target.value }))}
                className={`w-full px-2.5 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
              />
            </label>
            <label className="block">
              <span className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Rate ₹</span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={buyForm.rate}
                onChange={(e) => setBuyForm((p) => ({ ...p, rate: e.target.value }))}
                className={`w-full px-2.5 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
            <label className="block">
              <span className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Payment</span>
              <select
                value={buyForm.paymentStatus}
                onChange={(e) => setBuyForm((p) => ({ ...p, paymentStatus: e.target.value, paidNow: '' }))}
                className={`w-full px-2.5 py-2 rounded-xl ${theme.inputBg}`}
              >
                <option value="Credit">Credit (Udhar)</option>
                <option value="Paid">Paid Full</option>
                <option value="Partial">Partial Paid</option>
              </select>
            </label>
            {buyForm.paymentStatus !== 'Credit' && (
              <label className="block">
                <span className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Mode</span>
                <select
                  value={buyForm.paymentMode}
                  onChange={(e) => setBuyForm((p) => ({ ...p, paymentMode: e.target.value }))}
                  className={`w-full px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                >
                  <option>Bank</option>
                  <option>Cash</option>
                  <option>UPI</option>
                  <option>Cheque</option>
                </select>
              </label>
            )}
            {buyForm.paymentStatus === 'Partial' && (
              <label className="block">
                <span className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Paid Now ₹</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={buyForm.paidNow}
                  onChange={(e) => setBuyForm((p) => ({ ...p, paidNow: e.target.value }))}
                  className={`w-full px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
                />
              </label>
            )}
          </div>

          <p className="font-black text-emerald-700 text-sm">
            Total:{' '}
            {fmtINR(
              round2(
                Number(buyForm.qty || 0) * Number(buyForm.rate || 0) * (1 + (buyForm.documentType === 'GST_INVOICE' ? Number(buyForm.gstRate || 0) / 100 : 0)) +
                  Number(buyForm.freight || 0)
              )
            )}
          </p>

          <details className={`rounded-xl border border-stone-200 p-2.5 ${theme.subtleBg}`}>
            <summary className={`cursor-pointer font-bold text-xs ${theme.textSoft}`}>
              More details (GST Bill, Freight, Rejected Qty, Vehicle, Grade)
            </summary>
            <div className="mt-2.5 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={buyForm.documentType}
                  onChange={(e) => setBuyForm((p) => ({ ...p, documentType: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                >
                  <option value="INTERNAL_VOUCHER">Non-GST Bill</option>
                  <option value="GST_INVOICE">GST Tax Invoice</option>
                </select>
                <input
                  type="text"
                  placeholder={buyForm.documentType === 'GST_INVOICE' ? 'Invoice No. *' : 'Bill / Slip No.'}
                  value={buyForm.documentNumber}
                  onChange={(e) => setBuyForm((p) => ({ ...p, documentNumber: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
              </div>
              {buyForm.documentType === 'GST_INVOICE' && (
                <label className="block">
                  GST %{' '}
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={buyForm.gstRate}
                    onChange={(e) => setBuyForm((p) => ({ ...p, gstRate: e.target.value }))}
                    className={`w-20 px-2 py-1 rounded-lg ${theme.inputBg}`}
                  />
                </label>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Freight ₹"
                  value={buyForm.freight}
                  onChange={(e) => setBuyForm((p) => ({ ...p, freight: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
                />
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Rejected Qty"
                  value={buyForm.rejectedQty}
                  onChange={(e) => setBuyForm((p) => ({ ...p, rejectedQty: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
                />
                <input
                  type="text"
                  placeholder="Brought by / Driver"
                  value={buyForm.broughtBy}
                  onChange={(e) => setBuyForm((p) => ({ ...p, broughtBy: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
                <input
                  type="text"
                  placeholder="Vehicle No."
                  value={buyForm.vehicleNo}
                  onChange={(e) => setBuyForm((p) => ({ ...p, vehicleNo: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl uppercase ${theme.inputBg}`}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Reject reason"
                  value={buyForm.rejectReason}
                  onChange={(e) => setBuyForm((p) => ({ ...p, rejectReason: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
                <input
                  type="text"
                  placeholder="Grade / quality"
                  value={buyForm.grade}
                  onChange={(e) => setBuyForm((p) => ({ ...p, grade: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
                <input
                  type="text"
                  placeholder="Thickness / lot"
                  value={buyForm.thickness}
                  onChange={(e) => setBuyForm((p) => ({ ...p, thickness: e.target.value }))}
                  className={`px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                />
              </div>
            </div>
          </details>
        </EntryDialog>
      )}

      {/* Receive GRN Modal */}
      {inwardModal && (
        <EntryDialog
          id="grn-title"
          theme={theme}
          title={'Receive Purchase Bill (GRN)' + (inwardForm.purchaseOrderId ? ' · Against PO' : '')}
          closeLabel="Close purchase receipt"
          onClose={() => setInwardModal(null)}
          onSubmit={handleConfirmInward}
          onChange={() => setInwardError('')}
          error={inwardError}
          submitLabel="Save GRN Bill"
        >
          <p className="font-bold text-teal-600">
            {inwardModal.name} • {inwardModal.unit}
          </p>
          {activeReceiptLine && (() => {
            const pendingBefore = round2(Number(activeReceiptLine.qty || 0) - Number(activeReceiptLine.receivedQty || 0));
            const recvQty = Number(inwardForm.qty || 0);
            const billRate = Number(inwardForm.rate || 0);
            const rateDiff = round2(billRate - Number(activeReceiptLine.rate || 0));
            const pendingAfter = round2(pendingBefore - recvQty);
            return (
              <div className={`rounded-xl border p-2.5 text-[11px] space-y-1 ${Math.abs(rateDiff) > 0.01 || pendingAfter > 0 ? 'bg-amber-50 border-amber-300 text-amber-950' : 'bg-emerald-50 border-emerald-200 text-emerald-950'}`}>
                <div className="font-black">PO vs Bill Check · {activeReceiptOrder.orderNumber}</div>
                <div>
                  PO Qty pending: <strong>{pendingBefore} {inwardModal.unit}</strong> · Receiving: <strong>{recvQty}</strong>
                  {pendingAfter > 0 ? ` (${pendingAfter} still short/pending)` : ' (Complete)'}
                </div>
                <div>
                  PO Rate: <strong>{fmtINR(activeReceiptLine.rate)}</strong> · Bill Rate: <strong>{fmtINR(billRate)}</strong>
                  {Math.abs(rateDiff) > 0.01 && (
                    <span className={rateDiff > 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                      {' '}({rateDiff > 0 ? '+' : ''}{fmtINR(rateDiff)}/{inwardModal.unit}, total {rateDiff > 0 ? '+' : ''}{fmtINR(round2(rateDiff * recvQty))})
                    </span>
                  )}
                </div>
                <div className="opacity-80">Any difference is automatically sent to Profit &amp; Advice.</div>
              </div>
            );
          })()}
          <label>
            Receipt date {activeReceiptOrder?.date && <span className={theme.textMuted}> · PO dated {activeReceiptOrder.date}</span>}
            <input
              type="date"
              aria-label="Receipt date"
              required
              max={todayISO()}
              value={inwardForm.date}
              onChange={(e) => setInwardForm({ ...inwardForm, date: e.target.value, earlyReceiptReason: '' })}
              className={`w-full px-2 py-2 rounded-xl ${theme.inputBg}`}
            />
          </label>
          {isEarlyReceipt && (
            <div className="rounded-xl bg-amber-50 p-3 text-amber-900">
              <p className="font-bold">Receipt date is before {activeReceiptOrder.orderNumber}.</p>
              <p>Check both dates. If delivery really occurred before the order was entered, confirm why.</p>
              <label>
                Reason for early receipt
                <input
                  required
                  aria-label="Reason for early receipt"
                  maxLength={240}
                  className="w-full rounded-lg border border-amber-300 bg-white p-2"
                  value={inwardForm.earlyReceiptReason || ''}
                  onChange={(e) => setInwardForm({ ...inwardForm, earlyReceiptReason: e.target.value })}
                />
              </label>
            </div>
          )}
          <label className="block">
            Supplier
            <select
              aria-label="Supplier"
              className={`w-full px-2 py-2 ${theme.inputBg}`}
              value={inwardForm.supplierId || ''}
              disabled={Boolean(inwardForm.purchaseOrderId)}
              onChange={(e) => setInwardForm({ ...inwardForm, supplierId: e.target.value })}
            >
              <option value="">Default material supplier</option>
              {(data.suppliers || []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Purchase document type"
              className={`px-2 py-2 ${theme.inputBg}`}
              value={inwardForm.documentType || 'INTERNAL_VOUCHER'}
              onChange={(e) => setInwardForm({ ...inwardForm, documentType: e.target.value })}
            >
              <option value="INTERNAL_VOUCHER">GST · No — Non-GST bill</option>
              <option value="GST_INVOICE">GST · Yes — Tax invoice</option>
            </select>
            {[
              ['documentNumber', 'Document number'],
              ['lotReference', 'Supplier lot reference'],
              ['grade', 'Grade / quality'],
              ['thickness', 'Thickness / specification'],
            ].map(([field, label]) => (
              <input
                key={field}
                aria-label={label}
                placeholder={label}
                maxLength={120}
                required={field === 'documentNumber' && inwardForm.documentType === 'GST_INVOICE'}
                className={`px-2 py-2 ${theme.inputBg}`}
                value={inwardForm[field] || ''}
                onChange={(e) => setInwardForm({ ...inwardForm, [field]: e.target.value })}
              />
            ))}
          </div>
          {inwardForm.documentType === 'GST_INVOICE' && (
            <label>
              GST %{' '}
              <input
                type="number"
                min="0"
                max="100"
                required
                step=".01"
                value={inwardForm.gstRate ?? 18}
                className={theme.inputBg + ' w-20 rounded p-2'}
                onChange={(e) => setInwardForm({ ...inwardForm, gstRate: e.target.value })}
              />
            </label>
          )}
          <label>
            Payment{' '}
            <select
              value={inwardForm.paymentStatus || 'Credit'}
              onChange={(e) => setInwardForm({ ...inwardForm, paymentStatus: e.target.value, paidNow: '' })}
              className={theme.inputBg + ' p-2'}
            >
              <option>Credit</option>
              <option>Partial</option>
              <option>Paid</option>
            </select>
          </label>
          <label>
            Paid via{' '}
            <select
              disabled={!inwardForm.paymentStatus || inwardForm.paymentStatus === 'Credit'}
              className={theme.inputBg + ' p-2 rounded'}
              value={inwardForm.paymentMode || 'Cash'}
              onChange={(e) => setInwardForm({ ...inwardForm, paymentMode: e.target.value })}
            >
              <option>Cash</option>
              <option>Bank</option>
              <option>UPI</option>
              <option>Cheque</option>
            </select>
          </label>
          <p className="font-bold">Total incl. freight &amp; supplier GST · {fmtINR(purchaseTotal(inwardForm, inwardModal))}</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Accepted Qty ({inwardModal.unit})</label>
              <input
                aria-label="Qty"
                type="number"
                min="0"
                step="any"
                value={inwardForm.qty}
                onChange={(e) => setInwardForm({ ...inwardForm, qty: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                required
              />
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Rate / {inwardModal.unit} (₹)</label>
              <input
                aria-label="Rate"
                type="number"
                min="0"
                step="any"
                value={inwardForm.rate}
                onChange={(e) => setInwardForm({ ...inwardForm, rate: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
              />
              {(() => {
                const spec = { rawId: inwardModal.id, unit: inwardModal.unit, grade: inwardForm.grade, thickness: inwardForm.thickness };
                const supplierIntel = analyzeSupplierComparison(data.purchaseBills, spec, inwardForm);
                const comparable = purchaseComparables(data.purchaseBills, spec);
                const current = supplierIntel.current;
                const supplier = (data.suppliers || []).find((row) => row.id === inwardForm.supplierId);
                const same = comparable.filter((b) => supplier && b.supplierId === supplier.id);
                const rows = supplierIntel.others;
                return (
                  <div className="space-y-1">
                    <p>Same supplier vs others · same material, grade, thickness and unit</p>
                    <PriceComparison
                      kind="Purchase"
                      unit={inwardModal.unit}
                      value={inwardForm.rate}
                      effectiveValue={current.landed ?? undefined}
                      supplierIntel={supplierIntel}
                      entries={same.map((b) => ({ ...b, reference: b.grnNumber, party: b.supplierName, effectiveRate: receiptRates(b).landed }))}
                    />
                    <details>
                      <summary>All other suppliers ({rows.length})</summary>
                      {rows.map((o) => (
                        <p key={o.supplierId}>
                          {o.supplierName} · {o.lastDate}: ₹{o.lastQuoted.toFixed(2)} quoted · ₹{o.lastLanded?.toFixed(2)} landed
                          {o.rejectPct != null ? ' · ' + o.rejectPct.toFixed(1) + '% avg reject' : ''}
                          {o.deltaVsCurrent != null ? ' · current differs by ₹' + o.deltaVsCurrent.toFixed(2) : ''}
                        </p>
                      ))}
                    </details>
                    <p>Pre-tax recorded rates. Landed includes freight per accepted unit; drying losses require measured usable quantity.</p>
                  </div>
                );
              })()}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`block text-[10px] font-bold mb-1 text-rose-600`}>Rejected Qty (Not added to stock)</label>
              <input
                aria-label="Rejected Qty (Not added to stock)"
                type="number"
                min="0"
                step="any"
                value={inwardForm.rejectedQty}
                onChange={(e) => setInwardForm({ ...inwardForm, rejectedQty: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Reject Reason</label>
              <input
                aria-label="Reject Reason"
                type="text"
                placeholder="Moisture / cracks / grade"
                value={inwardForm.rejectReason}
                onChange={(e) => setInwardForm({ ...inwardForm, rejectReason: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Freight ₹</label>
              <input
                aria-label="Freight ₹"
                type="number"
                min="0"
                value={inwardForm.freight}
                onChange={(e) => setInwardForm({ ...inwardForm, freight: e.target.value })}
                className={`w-full px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Paid Now ₹</label>
              <input
                aria-label="Paid Now ₹"
                type="number"
                min="0"
                step="0.01"
                disabled={inwardForm.paymentStatus !== 'Partial'}
                placeholder="Partial payment only"
                value={
                  inwardForm.paymentStatus === 'Paid' ? purchaseTotal(inwardForm, inwardModal) : inwardForm.paymentStatus === 'Partial' ? inwardForm.paidNow : 0
                }
                onChange={(e) => setInwardForm({ ...inwardForm, paidNow: e.target.value })}
                className={`w-full px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Brought By / Driver</label>
              <input
                aria-label="Brought By / Driver"
                type="text"
                placeholder="Driver / person name"
                value={inwardForm.broughtBy || ''}
                onChange={(e) => setInwardForm({ ...inwardForm, broughtBy: e.target.value })}
                className={`w-full px-2.5 py-2 rounded-xl ${theme.inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Vehicle No.</label>
              <input
                aria-label="Vehicle No."
                type="text"
                placeholder="UP-32-XX"
                value={inwardForm.vehicleNo}
                onChange={(e) => setInwardForm({ ...inwardForm, vehicleNo: e.target.value })}
                className={`w-full px-2.5 py-2 rounded-xl font-mono uppercase ${theme.inputBg}`}
              />
            </div>
          </div>
        </EntryDialog>
      )}

      {paySupModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handlePaySupplier} className={`${theme.cardBg} w-full max-w-sm rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Pay Supplier — {paySupModal.name}</h3>
            <p className="font-bold text-orange-600">Current Payable: {fmtINR(paySupModal.payableBalance)}</p>
            <Mode className={theme.inputBg + ' rounded-xl p-2'} value={paymentChannel} onChange={(e) => setChannel(e.target.value)} />{' '}
            <input
              aria-label="Supplier payment amount"
              type="number"
              min="0.01"
              step=".01"
              max={paySupModal.payableBalance}
              value={paySupAmt}
              onChange={(e) => setPaySupAmt(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
              required
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setPaySupModal(null)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">
                Record Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {showAddRaw && (
        <EntryDialog
          id="raw-title"
          theme={theme}
          title="Add Raw Material"
          closeLabel="Close add raw material"
          onClose={() => setShowAddRaw(false)}
          onSubmit={handleCreateRaw}
          error={entryError}
        >
          <label>
            Material name
            <input
              type="text"
              placeholder="Any item · Fanthi, Core, Face, etc."
              value={newRaw.name}
              onChange={(e) => setNewRaw({ ...newRaw, name: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
              required
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              Category
              <input
                list="raw-kinds"
                className={theme.inputBg + ' rounded-xl px-2 min-w-0'}
                placeholder="Any category"
                value={newRaw.category}
                onChange={(e) => setNewRaw({ ...newRaw, category: e.target.value })}
              />
            </label>
            <datalist id="raw-kinds">
              {['Fanthi · फंठी', 'Core Veneer', 'Face Veneer', 'Glue / Chemical', 'Timber', 'Fuel & Utility', 'Packaging', 'Other'].map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
            <label>
              Unit
              <input
                type="text"
                placeholder="Unit (CFT, Sheets, Kg)"
                value={newRaw.unit}
                onChange={(e) => setNewRaw({ ...newRaw, unit: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
                required
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label>
              Opening quantity
              <input
                type="number"
                min="0"
                step="any"
                placeholder="Stock"
                value={newRaw.stockQty}
                onChange={(e) => setNewRaw({ ...newRaw, stockQty: e.target.value })}
                className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                required
              />
            </label>
            <label>
              Low stock level
              <input
                type="number"
                min="0"
                step="any"
                placeholder="Min Alert"
                value={newRaw.minQty}
                onChange={(e) => setNewRaw({ ...newRaw, minQty: e.target.value })}
                className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
              />
            </label>
            <label>
              Rate per unit ₹
              <input
                type="number"
                min="0"
                step="any"
                placeholder="Rate ₹"
                value={newRaw.avgCost}
                onChange={(e) => setNewRaw({ ...newRaw, avgCost: e.target.value })}
                className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                required
              />
            </label>
          </div>
          <label>
            Supplier name
            <input
              type="text"
              placeholder="Supplier Name"
              value={newRaw.supplier}
              onChange={(e) => setNewRaw({ ...newRaw, supplier: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
            />
          </label>
        </EntryDialog>
      )}

      {showAddSup && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleAddSupplier} className={`${theme.cardBg} w-full max-w-sm rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Add Supplier</h3>
            <input
              aria-label="Supplier Firm Name"
              type="text"
              placeholder="Supplier Firm Name"
              value={newSup.name}
              onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Supplier mobile number"
                type="tel"
                required
                inputMode="tel"
                placeholder="10-digit mobile *"
                value={newSup.phone}
                onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
              />
              {supplierError && (
                <p role="alert" className="text-rose-700">
                  {supplierError}
                </p>
              )}
              <input
                aria-label="City"
                type="text"
                placeholder="City"
                value={newSup.city}
                onChange={(e) => setNewSup({ ...newSup, city: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
              />
            </div>
            <input
              aria-label="Category (Timber / Resin)"
              type="text"
              placeholder="Category (Timber / Resin)"
              value={newSup.category}
              onChange={(e) => setNewSup({ ...newSup, category: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowAddSup(false)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-orange-600 text-white font-black cursor-pointer">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Purchase Order Modal (Multi-Item) */}
      {showAddPo && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreatePo}
            className={`${theme.cardBg} w-full max-w-lg rounded-2xl p-5 space-y-3 shadow-2xl text-xs max-h-[90dvh] overflow-y-auto`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className={`text-sm font-black ${theme.textMain}`}>Create Purchase Order (PO)</h3>
              <button
                type="button"
                onClick={() =>
                  setPoLines([...poLines, { rawId: data.rawMaterials?.[0]?.id || '', qty: '500', rate: String(data.rawMaterials?.[0]?.avgCost || 0) }])
                }
                className="px-2.5 py-1 rounded-lg bg-teal-100 text-teal-800 font-bold cursor-pointer"
              >
                + Add Line
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Supplier</label>
                <select
                  aria-label="Supplier"
                  value={poForm.supplierId}
                  onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl font-bold ${theme.inputBg}`}
                >
                  {(data.suppliers || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.city})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>PO Date</label>
                <input
                  aria-label="PO Date"
                  type="date"
                  value={poForm.date}
                  onChange={(e) => setPoForm({ ...poForm, date: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
                />
              </div>
            </div>
            <div className="space-y-2">
              {poLines.map((line, idx) => (
                <div key={idx} className={`rounded-xl p-2.5 space-y-2 ${theme.subtleBg}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[10px]">Item #{idx + 1}</span>
                    {poLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPoLines(poLines.filter((_, i) => i !== idx))}
                        className="text-[10px] font-bold text-rose-600 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-12 gap-2">
                    <select
                      aria-label="Raw Material"
                      value={line.rawId}
                      onChange={(e) => {
                        const rm = data.rawMaterials.find((r) => r.id === e.target.value);
                        setPoLines(poLines.map((l, i) => (i === idx ? { ...l, rawId: e.target.value, rate: String(rm?.avgCost || 0) } : l)));
                      }}
                      className={`col-span-6 px-2.5 py-2 rounded-xl font-bold ${theme.inputBg}`}
                    >
                      {data.rawMaterials.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label="Qty"
                      type="number"
                      min="0.01"
                      step="any"
                      required
                      placeholder="Qty"
                      value={line.qty}
                      onChange={(e) => setPoLines(poLines.map((l, i) => (i === idx ? { ...l, qty: e.target.value } : l)))}
                      className={`col-span-3 px-2 py-2 rounded-xl font-mono ${theme.inputBg}`}
                    />
                    <input
                      aria-label="Rate ₹"
                      type="number"
                      min="0"
                      step="any"
                      required
                      placeholder="Rate ₹"
                      value={line.rate}
                      onChange={(e) => setPoLines(poLines.map((l, i) => (i === idx ? { ...l, rate: e.target.value } : l)))}
                      className={`col-span-3 px-2 py-2 rounded-xl font-mono ${theme.inputBg}`}
                    />
                  </div>
                </div>
              ))}
            </div>
            {poError && (
              <p role="alert" className="rounded-lg bg-rose-100 p-2 text-[11px] font-semibold text-rose-800">
                {poError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowAddPo(false)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-teal-600 text-white font-black cursor-pointer">
                Create PO
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
