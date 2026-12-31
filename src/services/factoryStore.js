import { normalizePressUsage } from '../utils/pressUsage.js';
import { normalizeCEORuleSetting } from '../utils/ceoRules.js';
import { returnStock, priceJob, sum, dueFor, checkNumber, returnLines, applyReceipt } from '../utils/finance.js';
import { contractorSettlement } from '../utils/handover.js';
import { normalizeCEOAction, normalizeCEOOperations } from '../utils/ceoOperations.js';
import { SEED_FACTORY_DATA } from '../data/seedFactoryData.js';
import { createEmptyFactoryData } from '../data/emptyFactoryData.js';
import { calcBillTotals, calcItemTotals, round2, todayISO } from '../utils/plywoodMath.js';
import { orderStatus, purchaseValue } from '../utils/purchasing.js';
import { dispatchLines, validateMovementDate } from '../utils/dispatch.js';
import { checkedWages, paidShift, restoreLots, productKey, businessDay } from '../utils/reconciliation.js';
import { assertStockAvailableOnDate } from '../utils/registers.js';
import { snapshotInvoiceIssuer, missingInvoiceIssuerFields } from '../utils/invoicePrint.js';
import { validateBackupIntegrity } from '../utils/backupIntegrity.js';
import { preserveInvoiceNumbers, allocateInvoiceNumber, allocateQuoteNumber, allocateCreditNoteNumber } from '../utils/invoiceNumbers.js';
const STORAGE_KEY = 'plyforge_factory_erp_v1';

export class FactoryStorageError extends Error {}
const ratePrecision = (n) => Math.round(n * 1e8) / 1e8;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isRecordList = (value) => Array.isArray(value) && value.every(isRecord);
const normalizeReference = (value) => String(value || '').trim().toLowerCase();
const normalizeMachine = (value) => String(value || '').trim().toLowerCase();
function sameReference(data, value) {
  const ref = normalizeReference(value);
  return ref && ((data.productionBatches || []).some((b) => normalizeReference(b.productionReference) === ref) ||
    (data.contractJobs || []).some((j) => (j.pressRuns || []).some((r) => normalizeReference(r.productionReference) === ref)));
}
function validateProductionReview(data, reference, reason, warnings) {
  if (sameReference(data, reference)) throw Error('This production reference is already recorded. Reopen the existing production record.');
  if (warnings.length && (!normalizeReference(reference) || !String(reason || '').trim()))
    throw Error('Possible overlapping direct and contractor production. Enter a distinct production reference and explain the difference.');
}
// A worker's recorded assignment time and overtime must fit within the same business day.
function validateWorkerHours(data, empId, date, otHours, additionalHours = 0) {
  const assigned = sum(data.assignments, (row) => row.empId === empId && row.date === date ? row.hours : 0);
  if (round2(assigned + Number(otHours || 0) + additionalHours) > 24)
    throw Error('Assigned work and overtime together cannot exceed 24 hours per day.');
}
function restoreFinishedValue(product, lines) {
  if (!lines.length) return product;
  const oldQty = Number(product.sheetStock || 0);
  const oldArea = Number(product.sqftPerSheet || 32);
  const oldRate = Number(product.prodCostPerSqFt || 0);
  const qty = sum(lines, (line) => line.qty);
  const value = lines.reduce((total, line) => total + Number(line.stockRestoreValue), 0);
  return { ...product, sheetStock: oldQty + qty,
    prodCostPerSqFt: ratePrecision((oldQty * oldArea * oldRate + value) / ((oldQty + qty) * oldArea)) };
}
function valuedReturnLines(data, lines) {
  return lines.map((line) => {
    const product = data.finishedProducts.find((p) => p.id === line.productId);
    if (!product) throw Error('Returned product is missing from stock. Reconcile the product first.');
    const known = line.unitCostAtSale != null && line.unitCostAtSale !== '' &&
      Number.isFinite(Number(line.unitCostAtSale)) && Number(line.unitCostAtSale) >= 0;
    const rate = known ? Number(line.unitCostAtSale) : Number(product.prodCostPerSqFt || 0);
    return { ...line, stockRestoreValue: ratePrecision(Number(line.qty) * Number(line.sqftPerSheet || product.sqftPerSheet || 32) * rate),
      stockRestoreBasis: known ? 'ORIGINAL_INVOICE_COST' : 'CURRENT_COST_LEGACY_ESTIMATE' };
  });
}

// Only new master entries are normalized. Older documents keep their original contact details.
function mobileDigits(value) {
  return String(value ?? '')
    .replace(/[^0-9]/g, '')
    .replace(/^91(?=\d{10}$)/, '');
}

function contactMobile(input, records, role) {
  const mobile = mobileDigits(input);
  if (!/^\+?[\d ()-]+$/.test(String(input ?? '').trim()) || !/^[6-9]\d{9}$/.test(mobile) || /^(\d)\1{9}$/.test(mobile)) {
    throw Error('Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9. Do not repeat the same digit ten times.');
  }
  if (records.some((record) => mobileDigits(record.phone) === mobile)) throw Error(role + ' phone already registered.');
  return mobile;
}

function parseFactoryData(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Could not open this backup. Choose a backup file downloaded from this app.');
  }
  if (!isRecord(parsed) || !isRecord(parsed.settings)) {
    throw new Error('The file is missing factory settings.');
  }
  if (Object.hasOwn(parsed, '_pfPages') || Object.hasOwn(parsed, '__storage')) {
    throw new Error('This is not a valid exported backup file.');
  }
  for (const key of Object.keys(parsed)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new Error('The file contains invalid reserved keys.');
    }
  }
  // These collections were introduced after the original factory file format.
  const data = {
    purchaseOrders: [],
    supplierPayments: [],
    inquiries: [],
    contractors: [],
    contractJobs: [],
    contractorPayments: [],
    contractorAdvances: [],
    stockAdjustments: [],
    productionBatches: [],
    advances: [],
    qualityDispositions: [],
    suppliers: [],
    purchaseBills: [],
    bomRecipes: {},
    quotations: [],
    salesOrders: [],
    creditNotes: [],
    partyPayments: [],
    customerRefunds: [],
    ...parsed,
    settings: { ...SEED_FACTORY_DATA.settings, ...parsed.settings },
  };
  for (const [key, example] of Object.entries(SEED_FACTORY_DATA)) {
    if (Array.isArray(example) && !isRecordList(data[key])) {
      throw new Error(`Some entries in this backup are unreadable. Choose another backup.`);
    }
  }
  for (const key of [
    'ceoActions',
    'ceoShiftPlans',
    'ceoFuelLogs',
    'assignments',
    'cashEntries',
    'workRates',
    'cashPlan',
    'challans',
    'purchaseReturns',
  ]) {
    if (data[key] !== undefined && !isRecordList(data[key])) throw new Error('Invalid factory control records.');
  }
  for (const key of ['attendance', 'bomRecipes']) {
    if (!isRecord(data[key]) || !Object.values(data[key]).every(isRecord)) {
      throw new Error(`Some entries in this backup are unreadable. Choose another backup.`);
    }
  }
  for (const records of [data.bills, data.quotations, data.creditNotes]) {
    if (records.some((row) => row.items !== undefined && !isRecordList(row.items))) {
      throw new Error('The file contains invalid invoice line items.');
    }
  }
  return data;
}

export class FactoryStore {
  constructor(getStorage = typeof window === 'undefined' ? null : () => window.localStorage, options = {}) {
    this.getStorage = getStorage;
    this.emptyOnInit = Boolean(options.emptyOnInit);
    this.listeners = new Set();
    this.lastStored = undefined;
    this.recovery = null;
    this.data = null;
    this.remoteSync = null;
    this.remoteVersion = 1;
    this._load();
  }

  _id() {
    return this.command ? this.command.id + '-' + (this.serial = (this.serial || 0) + 1) : crypto.randomUUID();
  }
  _initialData() {
    return this._clone(this.emptyOnInit ? createEmptyFactoryData() : SEED_FACTORY_DATA);
  }

  _clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  _load() {
    if (!this.getStorage) {
      this.data = this._initialData();
      return;
    }
    try {
      this.lastStored = this.getStorage().getItem(STORAGE_KEY);
    } catch {
      this.recovery = 'This device cannot open saved drafts. Allow the site to save files and try again.';
      return;
    }
    if (this.lastStored !== null) {
      try {
        this.data = parseFactoryData(this.lastStored);
      } catch {
        this.recovery = 'The saved factory records could not be opened. Download the original data before replacing it.';
      }
      return;
    }
    try {
      this._save(this._initialData());
    } catch (error) {
      this.recovery = error.message;
    }
  }

  setRemoteSync(fn) {
    this.remoteSync = fn;
  }

  applyRemoteState(remoteState, version = 1) {
    const normalized = parseFactoryData(JSON.stringify(remoteState || createEmptyFactoryData()));
    this.remoteVersion = Number(version || 1);
    if (this.getStorage) {
      try {
        const raw = JSON.stringify(normalized);
        this.getStorage().setItem(STORAGE_KEY, raw);
        this.lastStored = raw;
      } catch {
        // Remote state stays authoritative even if localStorage cache is unavailable.
      }
    }
    this.data = normalized;
    this.recovery = null;
    this.listeners.forEach((fn) => fn(this.data));
  }

  _save(nextData, recover = false) {
    if (this.recovery && !(recover && typeof this.lastStored === 'string')) {
      throw new FactoryStorageError(this.recovery);
    }
    if (this.data || nextData.invoiceNumberHistory) nextData = preserveInvoiceNumbers(this.data, nextData);
    if (this.getStorage) {
      try {
        const storage = this.getStorage();
        if (storage.getItem(STORAGE_KEY) !== this.lastStored) {
          throw new FactoryStorageError('The saved records changed in another window. Reload SSM Infratech before retrying.');
        }
        const raw = JSON.stringify(nextData);
        storage.setItem(STORAGE_KEY, raw);
        this.lastStored = raw;
      } catch (error) {
        if (error instanceof FactoryStorageError) throw error;
        throw new FactoryStorageError('Could not save this entry. Free up space on this device and try again.');
      }
    }
    if (this.remoteSync && this.command) {
      try {
        this.stage?.(this.command, this.remoteVersion);
      } catch (e) {
        throw new FactoryStorageError(e.message);
      }
    }
    this.data = nextData;
    this.recovery = null;
    this.listeners.forEach((fn) => fn(this.data));
    if (this.remoteSync) {
      this.remoteSync(nextData, this.remoteVersion, this.command);
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getState() {
    return this.data;
  }

  updateSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('Invalid settings update.');
    const ALLOWED_KEYS = new Set([
      'factoryName', 'shortTag', 'gstin', 'stateCode', 'address', 'phone', 'email',
      'bankName', 'accountNo', 'ifsc', 'invoiceTerms', 'gstPrefix', 'nonGstPrefix',
      'quotePrefix', 'cnPrefix', 'nextGstNum', 'nextNonGstNum', 'nextQuoteNum', 'nextCnNum',
      'defaultGstRate', 'hsnCode', 'activeTheme', 'activeRole',
      'ceoTargetMarginPct', 'ceoLeadDays', 'ceoBufferDays', 'ceoQuoteDays',
      'ceoCreditDays', 'ceoDeadStockDays', 'ceoDieselSpikePct',
      'trackContractorInternals',
    ]);
    const cleanPatch = {};
    for (const [k, v] of Object.entries(patch)) {
      if (!ALLOWED_KEYS.has(k)) continue;
      if (typeof v === 'string' && v.length > 2000) throw Error(`Setting "${k}" is too long.`);
      cleanPatch[k] = normalizeCEORuleSetting(k, v);
    }
    for (const k of ['nextGstNum', 'nextNonGstNum', 'nextCnNum', 'nextQuoteNum']) {
      if (k in cleanPatch && (!Number.isSafeInteger(Number(cleanPatch[k])) || Number(cleanPatch[k]) < 1))
        throw Error('Number series must start at a positive whole number.');
    }
    this._save({
      ...this.data,
      settings: { ...this.data.settings, ...cleanPatch },
    });
  }

  // ── Production BOM Formulas ──
  saveBomRecipe(productId, recipe) {
    if (!this.data.finishedProducts.some((p) => p.id === productId)) throw Error('Select a product first.');
    const fields = ['corePerSheet', 'facePerSheet', 'glueKgPerSheet', 'overheadPerSheet'];
    if (
      fields.some((k) => !Number.isFinite(Number(recipe[k] ?? 0)) || Number(recipe[k] ?? 0) < 0) ||
      !fields.slice(0, 3).some((k) => Number(recipe[k]) > 0)
    )
      throw Error('Enter material usage and valid costs for this recipe.');
    const split = recipe.powerPerSheet != null && recipe.labourPerSheet != null;
    if (split && [recipe.powerPerSheet, recipe.labourPerSheet].some((x) => !Number.isFinite(x) || x < 0))
      throw Error('Invalid BOM expenses.');
    this._save({
      ...this.data,
      bomRecipes: {
        ...(this.data.bomRecipes || {}),
        [productId]: {
          corePerSheet: Math.max(0, Number(recipe.corePerSheet || 0)),
          facePerSheet: Math.max(0, Number(recipe.facePerSheet || 0)),
          glueKgPerSheet: Math.max(0, Number(recipe.glueKgPerSheet || 0)),
          overheadPerSheet: Math.max(0, Number(recipe.overheadPerSheet || 0)),
          ...(split ? { powerPerSheet: recipe.powerPerSheet, labourPerSheet: recipe.labourPerSheet } : {}),
          ...Object.fromEntries(
            ['coreId', 'faceId', 'glueId']
              .filter((k) => recipe[k] && this.data.rawMaterials.some((m) => m.id === recipe[k]))
              .map((k) => [k, recipe[k]])
          ),
        },
      },
    });
  }

  // ── Raw Materials, Itemized GRN Purchase Bills & Suppliers ──
  createPurchaseOrder({ supplierId, items, date }) {
    const supplier = this.data.suppliers.find((s) => s.id === supplierId);
    if (!supplier) throw new Error('Choose a registered supplier.');
    if (!Array.isArray(items) || !items.length) throw new Error('Add at least one material.');
    const seen = new Set();
    const lines = items.map((item) => {
      const raw = this.data.rawMaterials.find((r) => r.id === item.rawId);
      if (!raw) throw new Error('Choose a valid raw material for each line.');
      if (seen.has(raw.id)) throw new Error('Combine duplicate material lines before ordering.');
      seen.add(raw.id);
      return {
        rawId: raw.id,
        rawName: raw.name,
        unit: raw.unit,
        qty: purchaseValue(item.qty, 'quantity', 0.01),
        rate: purchaseValue(item.rate, 'rate'),
        receivedQty: 0,
      };
    });
    const orders = this.data.purchaseOrders || [];
    const number = orders.reduce((n, order) => Math.max(n, order.sequence || 0), 0) + 1;
    const order = {
      id: this._id(),
      sequence: number,
      orderNumber: `PO-${number}`,
      date: date || todayISO(),
      supplierId,
      supplierName: supplier.name,
      items: lines,
    };
    this._save({ ...this.data, purchaseOrders: [order, ...orders] });
    return order;
  }

  cancelPurchaseOrder(id) {
    const order = this.data.purchaseOrders.find((entry) => entry.id === id);
    if (!order || ['Received', 'Closed'].includes(orderStatus(order))) throw new Error('This order has no open quantity.');
    this._save({
      ...this.data,
      purchaseOrders: this.data.purchaseOrders.map((entry) => (entry.id === id ? { ...entry, closedOn: todayISO() } : entry)),
    });
  }

  addRawMaterial(item) {
    if (
      !item.name?.trim() ||
      this.data.rawMaterials.some(
        (r) =>
          r.name.toLowerCase() === item.name.trim().toLowerCase() &&
          r.unit.toLowerCase() ===
            String(item.unit || 'Kg')
              .trim()
              .toLowerCase()
      )
    )
      throw Error('Enter a distinct item and specification.');
    const next = {
      ...this.data,
      rawMaterials: [
        {
          id: this._id(),
          name: item.name.trim(),
          category: item.category || 'Timber',
          unit: item.unit || 'Kg',
          stockQty: Math.max(0, Number(item.stockQty || 0)),
          minQty: Math.max(0, Number(item.minQty || 0)),
          avgCost: Math.max(0, Number(item.avgCost || 0)),
          supplier: item.supplier || 'Local Supplier',
        },
        ...this.data.rawMaterials,
      ],
    };
    this._save(next);
  }

  inwardRawMaterial({
    id,
    addQty,
    rejectedQty = 0,
    rejectReason = '',
    unitCost,
    freight = 0,
    paidNow = 0,
    creditAmount = 0,
    vehicleNo = '',
    broughtBy = '',
    date,
    purchaseOrderId,
    expectedReceived,
    earlyReceiptReason = '',
    purchaseDetails,
    supplierId,
  }) {
    const rejQty = purchaseValue(rejectedQty, 'rejected quantity');
    const qty = rejQty > 0 && Number(addQty || 0) === 0 ? 0 : purchaseValue(addQty, 'received quantity', 0.01);
    const cost = purchaseValue(unitCost, 'unit cost');
    const fr = purchaseValue(freight, 'freight');
    validateMovementDate(date || todayISO(), '2000-01-01');
    const paid = purchaseValue(paidNow, 'payment');
    const matchedRaw = this.data.rawMaterials.find((rm) => rm.id === id);
    if (!matchedRaw) throw new Error('Choose an existing raw material.');
    const order = (this.data.purchaseOrders || []).find((o) => o.id === purchaseOrderId);
    const line = order?.items.find((item) => item.rawId === id);
    if (purchaseOrderId && (!line || order.closedOn || qty > round2(line.qty - line.receivedQty))) {
      throw new Error('Receipt exceeds the open purchase order quantity.');
    }
    if (line && expectedReceived !== line.receivedQty) throw new Error('Receipt quantity has changed. Reopen this order line.');
    const receiptDate = date || todayISO();
    if (order && receiptDate < order.date && !String(earlyReceiptReason || '').trim())
      throw Error('Receipt date is before the purchase order date. Confirm the actual date and record a reason for early receipt.');

    const rawMaterials =
      qty > 0
        ? this.data.rawMaterials.map((rm) => {
            if (rm.id !== id) return rm;
            const oldQty = Number(rm.stockQty || 0);
            const oldVal = oldQty * Number(rm.avgCost || 0);
            const newTotalQty = round2(oldQty + qty);
            const nextAvg = ratePrecision((oldVal + qty * cost + fr) / newTotalQty);
            return { ...rm, stockQty: newTotalQty, avgCost: nextAvg };
          })
        : this.data.rawMaterials;

    const taxableAmount = round2(qty * cost + fr);
    const gstRate = purchaseDetails?.documentType === 'GST_INVOICE' ? checkNumber(purchaseDetails.gstRate || 0, 'GST rate') : 0;
    if (gstRate > 100) throw Error('Invalid tax rate.');
    const gstAmount = round2((taxableAmount * gstRate) / 100);
    const totalAmt = round2(taxableAmount + gstAmount);
    if (round2(paid) > totalAmt || (creditAmount > 0 && round2(paid + Number(creditAmount)) !== totalAmt))
      throw Error('Payment and credit exceed or differ from the receipt total.');
    const unpaid = creditAmount > 0 ? purchaseValue(creditAmount, 'credit') : round2(totalAmt - paid);
    if (unpaid < 0 || unpaid > totalAmt) throw new Error('The payment or credit exceeds the receipt total.');
    const supObj = this.data.suppliers.find((s) =>
      order ? s.id === order.supplierId : supplierId ? s.id === supplierId : s.name === matchedRaw.supplier
    );
    if (!order && supplierId && !supObj) throw new Error('Select a registered supplier.');
    if (!supObj && unpaid > 0)
      throw new Error('Register this supplier or receive against a purchase order before recording credit.');

    const suppliers = (this.data.suppliers || []).map((s) =>
      unpaid > 0 && s.id === supObj?.id ? { ...s, payableBalance: round2(Number(s.payableBalance || 0) + unpaid) } : s
    );

    const documentNumber = String(purchaseDetails?.documentNumber || '')
      .trim()
      .toLowerCase();
    if (
      documentNumber &&
      this.data.purchaseBills.some(
        (r) =>
          r.supplierName === (supObj?.name || matchedRaw.supplier || 'Local Supplier') &&
          r.rawId === id &&
          r.purchaseDetails?.documentNumber?.toLowerCase() === documentNumber
      )
    )
      throw Error('Supplier document already recorded for this item.');
    const nextGrnNum = 501 + (this.data.purchaseBills?.length || 0);
    const purchaseRecord = {
      id: this._id(),
      grnNumber: `GRN-${nextGrnNum}`,
      ...(purchaseDetails
        ? {
            purchaseDetails: {
              documentType: ['GST_INVOICE', 'INTERNAL_VOUCHER'].includes(purchaseDetails.documentType)
                ? purchaseDetails.documentType
                : '',
              ...Object.fromEntries(
                ['documentNumber', 'lotReference', 'grade', 'thickness'].map((key) => [
                  key,
                  String(purchaseDetails[key] || '')
                    .trim()
                    .slice(0, 120),
                ])
              ),
            },
          }
        : {}),
      purchaseOrderId: order?.id || '',
      orderNumber: order?.orderNumber || '',
      ...(order && receiptDate < order.date ? { earlyReceiptReason: String(earlyReceiptReason).trim() } : {}),
      date: receiptDate,
      supplierId: supObj?.id || '',
      supplierName: supObj?.name || matchedRaw.supplier || 'Local Supplier',
      rawId: id,
      rawName: matchedRaw?.name || 'Raw Material',
      qty,
      rejectedQty: rejQty,
      rejectReason: String(rejectReason || '').trim(),
      unit: matchedRaw?.unit || 'Kg',
      rate: cost,
      freight: fr,
      totalAmt,
      taxableAmount,
      gstRate,
      gstAmount,
      paymentMode: purchaseDetails?.paymentMode || 'Cash',
      paidAmt: round2(Math.max(0, totalAmt - unpaid)),
      creditAmt: unpaid,
      vehicleNo: (vehicleNo || '').trim().toUpperCase(),
      ...(String(broughtBy || '').trim() ? { broughtBy: String(broughtBy).trim().slice(0, 120) } : {}),
      ...(order && line
        ? {
            poVariance: {
              orderedQty: Number(line.qty || 0),
              orderedRate: Number(line.rate || 0),
              actualRate: cost,
              rateDiff: round2(cost - Number(line.rate || 0)),
              valueDiff: round2((cost - Number(line.rate || 0)) * qty),
              receivedBefore: Number(line.receivedQty || 0),
              pendingAfter: round2(Math.max(0, Number(line.qty || 0) - Number(line.receivedQty || 0) - qty)),
            },
          }
        : {}),
    };

    this._save({
      ...this.data,
      rawMaterials,
      suppliers,
      purchaseOrders: order
        ? this.data.purchaseOrders.map((entry) =>
            entry.id !== order.id
              ? entry
              : {
                  ...order,
                  items: order.items.map((item) =>
                    item !== line
                      ? item
                      : {
                          ...item,
                          receivedQty: round2(item.receivedQty + qty),
                          rejectedQty: round2(Number(item.rejectedQty || 0) + rejQty),
                        }
                  ),
                }
          )
        : this.data.purchaseOrders,
      purchaseBills: [purchaseRecord, ...(this.data.purchaseBills || [])],
    });
    return purchaseRecord;
  }

  paySupplier({ supplierId, amount, mode = 'Bank' }) {
    const amt = purchaseValue(amount, 'payment', 0.01);
    const supplier = this.data.suppliers.find((s) => s.id === supplierId);
    if (!supplier || amt > Number(supplier.payableBalance)) throw new Error('The payment exceeds the supplier balance.');
    const suppliers = (this.data.suppliers || []).map((s) =>
      s.id === supplierId ? { ...s, payableBalance: Math.max(0, round2(Number(s.payableBalance || 0) - amt)) } : s
    );
    const payment = { id: this._id(), supplierId, supplierName: supplier.name, mode, amount: amt, date: todayISO() };
    this._save({ ...this.data, suppliers, supplierPayments: [payment, ...(this.data.supplierPayments || [])] });
  }

  receiveSupplierRefund({ returnId, amount, mode }) {
    const note = this.data.purchaseReturns?.find((n) => n.id === returnId);
    const sup = note && this.data.suppliers.find((x) => x.id === note.supplierId);
    const val = checkNumber(amount, 'refund', 0.01);
    if (
      !sup ||
      !['Cash', 'Bank', 'UPI', 'Cheque'].includes(mode) ||
      val > round2(-sup.payableBalance) ||
      val > round2(note.total - Number(note.refunded || 0))
    )
      throw Error('Refund exceeds the supplier credit or debit note balance.');
    const entry = {
      id: this._id(),
      supplierId: sup.id,
      supplierName: sup.name,
      returnId,
      date: todayISO(),
      mode,
      amount: val,
      kind: 'REFUND',
      reference: note.number,
    };
    this._save({
      ...this.data,
      suppliers: this.data.suppliers.map((s) => (s === sup ? { ...s, payableBalance: round2(s.payableBalance + val) } : s)),
      purchaseReturns: this.data.purchaseReturns.map((n) =>
        n === note ? { ...n, refunded: round2(Number(n.refunded || 0) + val) } : n
      ),
      supplierPayments: [entry, ...(this.data.supplierPayments || [])],
    });
  }
  addSupplier(sup) {
    if (!sup.name?.trim()) throw Error('Enter the supplier name.');
    const phone = contactMobile(sup.phone, this.data.suppliers, 'Supplier');
    const created = {
      id: this._id(),
      name: sup.name.trim(),
      phone,
      city: (sup.city || '').trim(),
      category: sup.category || 'Timber Logs',
      payableBalance: Math.max(0, Number(sup.payableBalance || 0)),
    };
    this._save({ ...this.data, suppliers: [created, ...(this.data.suppliers || [])] });
  }

  // ── Production Batches ──
  productionBatchReview({ date = todayISO(), machine = 'Hot Press #1', productId, bGradeProductId }) {
    const products = [productId, bGradeProductId].filter(Boolean);
    const press = normalizeMachine(machine || 'Hot Press #1');
    const batchDate = date || todayISO();
    if (!press || !products.length) return [];
    const warnings = [];
    for (const job of this.data.contractJobs || []) {
      for (const run of job.pressRuns || []) {
        if (press !== normalizeMachine(run.machine) || !products.includes(run.productId)) continue;
        let from, to;
        try { from = businessDay(run.start); to = businessDay(run.end); }
        catch { warnings.push('Review an older press run with missing dates in contractor job ' + (job.number || 'press run') + '.'); continue; }
        if (batchDate >= from && batchDate <= to)
          warnings.push('Same machine, product and date appear in contractor job ' + (job.number || 'press run') + '.');
      }
    }
    return warnings;
  }

  contractPressReview({ machine, start, end, productId }) {
    let from, to;
    try { from = businessDay(start); to = businessDay(end); } catch { return []; }
    const press = normalizeMachine(machine);
    if (!press || !productId) return [];
    return (this.data.productionBatches || []).filter((b) =>
      press === normalizeMachine(b.machine) &&
      (b.productId === productId || b.bGradeProductId === productId) && b.date >= from && b.date <= to
    ).map((b) => 'Same machine, product and date appear in direct batch ' + (b.batchNo || 'production') + '.');
  }

  logProductionBatch(batch) {
    const aGrade = Number(batch.aGradeSheets ?? 0);
    const bGrade = Number(batch.bGradeSheets ?? 0);
    const scrap = Number(batch.scrapSheets ?? 0);
    if (![aGrade, bGrade, scrap].every((qty) => Number.isSafeInteger(qty) && qty >= 0)) {
      throw new Error('Enter whole, non-negative sheet counts.');
    }
    if (aGrade + bGrade === 0) throw new Error('Enter at least one accepted A- or B-grade sheet.');
    if (!this.data.finishedProducts.some((product) => product.id === batch.productId)) {
      throw new Error('Select the target A-grade product.');
    }
    const routeBGrade = bGrade > 0 && batch.bGradeProductId;
    if (routeBGrade && !this.data.finishedProducts.some((product) => product.id === batch.bGradeProductId)) {
      throw new Error('Select an existing B-grade product or choose Ignore B-Grade Stock.');
    }
    const coreUsed = Number(batch.coreUsed ?? 0);
    const faceUsed = Number(batch.faceUsed ?? 0);
    const glueUsedKg = Number(batch.glueUsedKg ?? 0);
    const otherCost = Number(batch.otherCost ?? 0);
    if (!Number.isFinite(otherCost) || otherCost < 0) {
      throw new Error('Enter a valid, non-negative fuel and labour cost.');
    }

    const usage = new Map();
    const inputs = [
      [batch.coreId, coreUsed, 'core'],
      [batch.faceId, faceUsed, 'face'],
      [batch.glueId, glueUsedKg, 'glue'],
    ];
    for (const [id, qty, label] of inputs) {
      if (!Number.isFinite(qty) || qty < 0 || qty !== round2(qty)) {
        throw new Error(`Enter a non-negative ${label} quantity with up to two decimal places.`);
      }
      if (qty === 0) continue;
      if (!this.data.rawMaterials.some((material) => material.id === id)) {
        throw new Error(`Select a raw material for ${label} consumption.`);
      }
      usage.set(id, round2((usage.get(id) || 0) + qty));
    }
    if (batch.powerFuelCost != null || batch.labourOtCost != null) {
      const parts = [Number(batch.powerFuelCost || 0), Number(batch.labourOtCost || 0)];
      if (parts.some((x) => !Number.isFinite(x) || x < 0) || round2(parts[0] + parts[1]) !== round2(otherCost))
        throw Error('Reconcile power and labour costs to the batch overhead.');
    }
    if (!usage.size) throw Error('Record material consumption before posting finished stock.');
    if (!aGrade && !routeBGrade) throw Error('Choose a B-grade product for this output.');
    validateMovementDate(batch.date || todayISO(), '2000-01-01');
    const overlapWarnings = this.productionBatchReview({ ...batch, bGradeProductId: routeBGrade ? batch.bGradeProductId : '' });
    validateProductionReview(this.data, batch.productionReference, batch.duplicateReviewReason, overlapWarnings);
    let rawCost = 0;
    const rawMaterials = this.data.rawMaterials.map((rm) => {
      const deduct = usage.get(rm.id);
      if (!deduct) return rm;
      const reserved = (this.data.purchaseBills || [])
        .filter((lot) => lot.rawId === rm.id)
        .reduce((sum, lot) => sum + Number(lot.drying?.remainingQty || 0), 0);
      const available = round2(Number(rm.stockQty || 0) - reserved);
      if (!Number.isFinite(available) || deduct > available) {
        throw new Error(`${rm.name} needs ${deduct} ${rm.unit}. Available stock is ${available} ${rm.unit}.`);
      }
      rawCost += deduct * Number(rm.avgCost || 0);
      return { ...rm, stockQty: round2(Number(rm.stockQty) - deduct) };
    });

    const totalBatchCost = round2(rawCost + otherCost);
    const usableSheets = aGrade + (routeBGrade ? bGrade : 0);
    const costPerSheet = Math.round(totalBatchCost / usableSheets);
    const allocation = totalBatchCost / usableSheets;

    let targetProdName = batch.productName || 'Plywood Batch';
    const finishedProducts = this.data.finishedProducts.map((fp) => {
      let next = fp;
      if (fp.id === batch.productId) {
        targetProdName = `${fp.name} • ${fp.thickness} (${fp.sizeId.replace('x', '×')})`;
        const oldQty = Number(fp.sheetStock || 0);
        const area = Number(fp.sqftPerSheet || 32);
        const nextCostSqFt =
          aGrade > 0
            ? ratePrecision((oldQty * area * Number(fp.prodCostPerSqFt || 0) + aGrade * allocation) / ((oldQty + aGrade) * area))
            : fp.prodCostPerSqFt;
        next = {
          ...next,
          sheetStock: oldQty + aGrade,
          prodCostPerSqFt: nextCostSqFt,
        };
      }
      if (routeBGrade && fp.id === batch.bGradeProductId) {
        const oldQty = Number(next.sheetStock || 0);
        const area = Number(next.sqftPerSheet || 32);
        next = {
          ...next,
          sheetStock: oldQty + bGrade,
          prodCostPerSqFt:
            bGrade > 0
              ? ratePrecision(
                  (oldQty * area * Number(next.prodCostPerSqFt || 0) + bGrade * allocation) / ((oldQty + bGrade) * area)
                )
              : next.prodCostPerSqFt,
        };
      }
      return next;
    });

    const newBatch = {
      id: this._id(),
      batchNo: `PR-${String(this.data.productionBatches.length + 101)}`,
      date: batch.date || todayISO(),
      shift: batch.shift || 'Day Shift (Press #1)',
      productId: batch.productId,
      bGradeProductId: routeBGrade ? batch.bGradeProductId : '',
      productName: targetProdName,
      aGradeSheets: aGrade,
      bGradeSheets: bGrade,
      scrapSheets: scrap,
      coreId: batch.coreId,
      faceId: batch.faceId,
      glueId: batch.glueId,
      recipe: this.data.bomRecipes?.[batch.productId],
      coreUsed,
      faceUsed,
      glueUsedKg,
      otherCost,
      machine: batch.machine || 'Hot Press #1',
      ...(batch.productionReference ? { productionReference: String(batch.productionReference).trim() } : {}),
      ...(overlapWarnings.length ? { duplicateReview: { warnings: overlapWarnings,
        reason: String(batch.duplicateReviewReason).trim(), reviewedOn: todayISO() } } : {}),
      powerFuelCost: Number(batch.powerFuelCost || 0),
      labourOtCost: Number(batch.labourOtCost || 0),
      totalBatchCost,
      costPerSheet,
      supervisor: batch.supervisor || 'Plant Supervisor',
    };

    this._save({
      ...this.data,
      rawMaterials,
      finishedProducts,
      productionBatches: [newBatch, ...this.data.productionBatches],
    });
    return newBatch;
  }

  addContractor({ name, phone, ratePerSheet }) {
    if (!name?.trim()) throw Error('Enter the contractor name.');
    const mobile = contactMobile(phone, this.data.contractors, 'Contractor');
    const rate = Number(ratePerSheet);
    if (!Number.isFinite(rate) || rate < 0) throw new Error('Enter a valid rate per accepted sheet.');
    const contractor = { id: this._id(), name: name.trim(), phone: mobile, ratePerSheet: rate, balance: 0 };
    this._save({ ...this.data, contractors: [contractor, ...(this.data.contractors || [])] });
    return contractor;
  }

  loadContractorDemoData() {
    if ((this.data.contractors || []).length || (this.data.contractJobs || []).length) {
      throw new Error('Contractor demo can be loaded only before contractor records are entered.');
    }
    this._save({
      ...this.data,
      contractors: this._clone(SEED_FACTORY_DATA.contractors),
      contractJobs: this._clone(SEED_FACTORY_DATA.contractJobs),
      contractorPayments: this._clone(SEED_FACTORY_DATA.contractorPayments),
      qualityDispositions: this._clone(SEED_FACTORY_DATA.qualityDispositions),
    });
  }

  recordLotDrying({ lotId, dryQty, workerHours, date, note = '' }) {
    const lot = (this.data.purchaseBills || []).find((item) => item.id === lotId);
    if (!lot || lot.drying) throw new Error('Select a purchase receipt not yet registered for drying.');
    validateMovementDate(date || todayISO(), lot.date || '2000-01-01');
    const raw = this.data.rawMaterials.find((item) => item.id === lot.rawId);
    const dry = purchaseValue(dryQty, 'usable dry quantity');
    const hours = purchaseValue(workerHours, 'factory worker hours', 0.01);
    // A partial supplier return reduces this lot's wet quantity, not its eligibility for drying.
    const alreadyReturned = sum(this.data.purchaseReturns, (r) => r.purchaseId === lot.id ? r.qty : 0);
    const wet = round2(Number(lot.qty) - alreadyReturned);
    for (const returned of this.data.purchaseReturns || []) {
      if (returned.purchaseId === lotId) validateMovementDate(date || todayISO(), returned.date || lot.date);
    }
    const loss = round2(wet - dry);
    const reserved = (this.data.purchaseBills || [])
      .filter((item) => item.rawId === lot.rawId)
      .reduce((sum, item) => sum + Number(item.drying?.remainingQty || 0), 0);
    if (!raw || !Number.isFinite(wet) || wet <= 0 || loss < 0 || wet > round2(Number(raw.stockQty) - reserved))
      throw new Error('Drying quantities exceed the unallocated stock for this receipt.');
    const drying = {
      date: date || todayISO(),
      wetQty: wet,
      dryQty: dry,
      remainingQty: dry,
      lossQty: loss,
      lossUnitCost: Number(raw.avgCost || 0),
      lossCost: round2(loss * Number(raw.avgCost || 0)),
      costTreatment: 'INVENTORY_LOSS',
      workerHours: hours,
      note: String(note).trim(),
    };
    this._save({
      ...this.data,
      purchaseBills: this.data.purchaseBills.map((item) => (item.id === lotId ? { ...item, drying } : item)),
      rawMaterials: this.data.rawMaterials.map((item) =>
        item.id === raw.id ? { ...item, stockQty: round2(Number(item.stockQty) - loss) } : item
      ),
    });
    return drying;
  }

  recordContractPressRun({ jobId, machine, start, end, cycles, productId, goodQty, rejectedQty, productionReference = '', duplicateReviewReason = '' }) {
    const job = (this.data.contractJobs || []).find(
      (item) => item.id === jobId && item.status === 'ISSUED' && item.workflow === 'SAME_SITE'
    );
    const product = this.data.finishedProducts.find((item) => item.id === productId);
    const press = String(machine || '').trim();
    const duration = (Date.parse(end) - Date.parse(start)) / 60000;
    const count = Number(cycles),
      good = Number(goodQty || 0),
      reject = Number(rejectedQty || 0);
    if (
      !job ||
      !product ||
      !press ||
      !Number.isFinite(duration) ||
      duration <= 0 ||
      ![count, good, reject].every(Number.isSafeInteger) ||
      count <= 0 ||
      good < 0 ||
      reject < 0 ||
      good + reject <= 0
    )
      throw new Error('Enter the machine, valid start/end, cycles and output for the issued job.');
    validateMovementDate(businessDay(start), job.date);
    validateMovementDate(businessDay(end), businessDay(start));
    const runs = job.pressRuns || [];
    if (
      (this.data.contractJobs || []).some((entry) =>
        (entry.pressRuns || []).some(
          (run) =>
            run.machine.toLowerCase() === press.toLowerCase() &&
            Date.parse(start) < Date.parse(run.end) &&
            Date.parse(end) > Date.parse(run.start)
        )
      )
    )
      throw new Error('A run for this machine overlaps the selected time.');
    const overlapWarnings = this.contractPressReview({ machine: press, start, end, productId });
    validateProductionReview(this.data, productionReference, duplicateReviewReason, overlapWarnings);
    const run = {
      id: this._id(),
      machine: press,
      ...(productionReference ? { productionReference: String(productionReference).trim() } : {}),
      ...(overlapWarnings.length ? { duplicateReview: { warnings: overlapWarnings, reason: String(duplicateReviewReason).trim(), reviewedOn: todayISO() } } : {}),
      start,
      end,
      durationMinutes: duration,
      cycles: count,
      productId,
      thickness: product.thickness,
      sizeId: product.sizeId,
      goodQty: good,
      rejectedQty: reject,
    };
    this._save({
      ...this.data,
      contractJobs: this.data.contractJobs.map((item) => (item.id === jobId ? { ...item, pressRuns: [...runs, run] } : item)),
    });
    return run;
  }

  issueContractJob({ contractorId, materials, date, note = '', process = 'AUTO', costBasis = 'AREA' }) {
    const contractor = (this.data.contractors || []).find((item) => item.id === contractorId);
    if (!contractor) throw new Error('Select a contractor.');
    if (!Array.isArray(materials) || !materials.length) throw new Error('Add raw material to issue.');
    const quantities = new Map();
    const lots = new Map();
    for (const line of materials) {
      const material = this.data.rawMaterials.find((item) => item.id === line.rawId);
      const qty = Number(line.qty);
      if (!material || !Number.isFinite(qty) || qty <= 0 || qty !== round2(qty)) {
        throw new Error('Enter a valid raw material and quantity.');
      }
      if (line.lotId) {
        const lot = (this.data.purchaseBills || []).find((item) => item.id === line.lotId && item.rawId === material.id);
        const allocated = round2((lots.get(line.lotId) || 0) + qty);
        if (!lot?.drying || allocated > Number(lot.drying.remainingQty)) throw new Error('Issue exceeds the drying lot balance.');
        if ((date || todayISO()) < lot.drying.date) throw Error('Issue cannot predate drying.');
        lots.set(line.lotId, allocated);
      }
      quantities.set(material.id, round2((quantities.get(material.id) || 0) + qty));
    }
    const issued = [...quantities].map(([rawId, qty]) => {
      const material = this.data.rawMaterials.find((item) => item.id === rawId);
      if (qty > Number(material.stockQty || 0)) throw new Error(`${material.name} has insufficient stock.`);
      const lotAllocations = (this.data.purchaseBills || [])
        .filter((item) => item.rawId === rawId && lots.has(item.id))
        .map((item) => ({ lotId: item.id, qty: lots.get(item.id), reference: item.grnNumber }));
      const reserved = (this.data.purchaseBills || [])
        .filter((item) => item.rawId === rawId)
        .reduce((sum, item) => sum + Number(item.drying?.remainingQty || 0), 0);
      const lotQty = round2(lotAllocations.reduce((sum, item) => sum + item.qty, 0));
      if (round2(qty - lotQty) > round2(Number(material.stockQty) - reserved))
        throw new Error('Choose a drying lot for the allocated stock.');
      return {
        rawId,
        name: material.name,
        unit: material.unit,
        qty,
        unitCost: Number(material.avgCost || 0),
        ...(lotAllocations.length ? { lotAllocations } : {}),
      };
    });
    const rawMaterials = this.data.rawMaterials.map((item) => ({
      ...item,
      stockQty: round2(Number(item.stockQty || 0) - (quantities.get(item.id) || 0)),
    }));
    validateMovementDate(date || todayISO(), '2000-01-01');
    const job = {
      id: this._id(),
      number: `JOB-${(this.data.contractJobs || []).length + 1}`,
      contractorId,
      contractorName: contractor.name,
      date: date || todayISO(),
      note: note.trim(),
      status: 'ISSUED',
      materials: issued,
      outputs: [],
      rawReturns: [],
      rawWaste: [],
      charge: 0,
      paidAmount: 0,
      costBasis: costBasis === 'PIECE' ? 'PIECE' : 'AREA',
      ...(process === 'PRESS' || (process === 'AUTO' && lots.size)
        ? { workflow: 'SAME_SITE', pressRuns: [] }
        : { workflow: 'DIRECT' }),
    };
    const purchaseBills = lots.size
      ? this.data.purchaseBills.map((item) =>
          lots.has(item.id)
            ? { ...item, drying: { ...item.drying, remainingQty: round2(item.drying.remainingQty - lots.get(item.id)) } }
            : item
        )
      : this.data.purchaseBills;
    this._save({ ...this.data, rawMaterials, purchaseBills, contractJobs: [job, ...(this.data.contractJobs || [])] });
    return job;
  }

  receiveContractJob({ jobId, outputs, rawReturns = [], rawWaste = [], rawUsed, rateLines = [], expenseIds = [], pressUsageRounds = [] }) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    if (!job || job.status !== 'ISSUED') throw new Error('Select an issued job.');
    const usage = normalizePressUsage(pressUsageRounds, job.date);
    if (job.workflow === 'SAME_SITE') {
      const byProduct = new Map();
      for (const run of job.pressRuns || []) {
        const row = byProduct.get(run.productId) || { productId: run.productId, goodQty: 0, rejectedQty: 0 };
        row.goodQty += run.goodQty;
        row.rejectedQty += run.rejectedQty;
        byProduct.set(run.productId, row);
      }
      outputs = [...byProduct.values()];
    }
    if ((job.pressRuns || []).some((r) => businessDay(r.end) > todayISO()) || job.date > todayISO())
      throw Error('Receipt cannot predate processing.');
    if (!Array.isArray(outputs) || !outputs.length) throw new Error('Enter finished goods or record a press run before receipt.');
    const countedOutputs = outputs.map((line) => {
      const product = this.data.finishedProducts.find((item) => item.id === line.productId);
      const goodQty = Number(line.goodQty || 0);
      const rejectedQty = Number(line.rejectedQty || 0);
      if (
        !product ||
        !Number.isSafeInteger(goodQty) ||
        !Number.isSafeInteger(rejectedQty) ||
        goodQty < 0 ||
        rejectedQty < 0 ||
        goodQty + rejectedQty === 0
      ) {
        throw new Error('Enter valid accepted and rejected sheet counts for each size.');
      }
      return { productId: product.id, name: product.name, sizeId: product.sizeId, goodQty, rejectedQty };
    });
    const returned = new Map();
    const wasted = new Map();
    for (const [entries, bucket] of [
      [rawReturns, returned],
      [rawWaste, wasted],
    ]) {
      for (const line of entries) {
        const qty = Number(line.qty || 0);
        if (!job.materials.some((item) => item.rawId === line.rawId) || !Number.isFinite(qty) || qty < 0 || qty !== round2(qty)) {
          throw new Error('Enter valid returned and wasted material quantities.');
        }
        bucket.set(line.rawId, round2((bucket.get(line.rawId) || 0) + qty));
      }
    }
    const accounting = job.materials.map((item) => {
      const returnQty = returned.get(item.rawId) || 0;
      const wasteQty = wasted.get(item.rawId) || 0;
      if (round2(returnQty + wasteQty) > item.qty) throw new Error(`${item.name} returns and waste exceed the issued quantity.`);
      const remainder = round2(item.qty - returnQty - wasteQty);
      const usedQty = rawUsed === undefined && !this.command ? remainder : checkNumber(rawUsed?.[item.rawId], 'used quantity');
      if (rawUsed?.[item.rawId] === '' || usedQty > remainder) throw Error('Enter actual consumption within issued quantity.');
      return { rawId: item.rawId, returnedQty: returnQty, wasteQty, usedQty, pendingQty: round2(remainder - usedQty) };
    });
    const rawMaterials = this.data.rawMaterials.map((item) => ({
      ...returnStock(item, returned.get(item.id) || 0, job.materials.find((m) => m.rawId === item.id)?.unitCost),
    }));
    if (countedOutputs.some((x) => x.goodQty > 0) && !accounting.some((r) => r.usedQty > 0 || r.pendingQty > 0))
      throw Error('Cannot receive finished goods without material usage.');
    const totalGood = countedOutputs.reduce((sum, item) => sum + item.goodQty, 0);
    const contractor = this.data.contractors.find((item) => item.id === job.contractorId);
    const rates = priceJob(this.data, contractor, countedOutputs, rateLines);
    const charge = sum(rates, (r) => r.amount);
    const linkedExpenses = expenseIds.map((id) => this.data.expenses.find((e) => e.id === id && e.status !== 'VOID'));
    if (
      new Set(expenseIds).size !== expenseIds.length ||
      linkedExpenses.some((e) => !e || this.data.contractJobs.some((j) => j.expenseIds?.includes(e.id)))
    )
      throw Error('Select unused company expenses.');
    const overhead = sum(linkedExpenses, (e) => e.amount);
    const updated = {
      ...job,
      rates,
      expenseIds,
      overhead,
      outputs: countedOutputs,
      ...(usage.length ? { pressUsageRounds: usage } : {}),
      rawReturns: accounting,
      charge,
      status: 'RECEIVED',
      receivedOn: todayISO(),
    };
    this._save({
      ...this.data,
      rawMaterials,
      purchaseBills: restoreLots(this.data.purchaseBills, job.materials, accounting),
      contractJobs: this.data.contractJobs.map((item) => (item.id === jobId ? updated : item)),
    });
    return updated;
  }

  contractJobReview(jobId) {
    const job = this.data.contractJobs.find((j) => j.id === jobId);
    if (!job || job.status !== 'RECEIVED') return [];
    const warnings = [];
    const expected = new Map();
    for (const output of job.outputs || []) {
      if (!Number(output.goodQty || 0)) continue;
      const recipe = this.data.bomRecipes?.[output.productId];
      if (!recipe) {
        warnings.push('No material consumption standard is configured for ' + (output.name || 'this product') + '.');
        continue;
      }
      for (const [perSheet, rawId] of [['corePerSheet', 'coreId'], ['facePerSheet', 'faceId'], ['glueKgPerSheet', 'glueId']]) {
        const required = Number(recipe[perSheet] || 0) * Number(output.goodQty || 0);
        if (!required) continue;
        if (!recipe[rawId]) {
          warnings.push('A material in the standard for ' + (output.name || 'this product') + ' is not linked to stock.');
          continue;
        }
        expected.set(recipe[rawId], (expected.get(recipe[rawId]) || 0) + required);
      }
    }
    for (const [rawId, qty] of expected) {
      const actual = Number(job.rawReturns?.find((r) => r.rawId === rawId)?.usedQty || 0);
      if (round2(actual) !== round2(qty)) {
        const item = this.data.rawMaterials.find((r) => r.id === rawId);
        warnings.push((item?.name || 'Material') + ': ' + actual + ' used vs ' + round2(qty) + ' for accepted output under the configured standard.');
      }
    }
    return [...new Set(warnings)];
  }

  approveContractJob(jobId, { reviewReason = '' } = {}) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    if (!job || job.status !== 'RECEIVED') throw new Error('Select a received job for approval.');
    if (job.rawReturns.some((r) => r.pendingQty > 0)) throw Error('Reconcile outstanding material before approval.');
    if (job.outputs.some((o) => o.goodQty > 0) && !job.rawReturns.some((r) => r.usedQty > 0))
      throw Error('No raw material used. Check returned quantities before approval.');
    if (job.receivedOn > todayISO()) throw Error('Approval cannot predate receipt.');
    const warnings = this.contractJobReview(jobId);
    // Real application and API commands must obtain an explicit review. Older direct-store
    // imports/test fixtures can still be reconstructed, but visibly retain an unconfirmed review.
    if (warnings.length && this.command && !String(reviewReason || '').trim())
      throw Error('Review the material consumption warnings and enter an owner confirmation reason before approval.');
    const additions = new Map();
    for (const output of job.outputs) {
      additions.set(output.productId, (additions.get(output.productId) || 0) + output.goodQty);
    }
    const rawCost = job.materials.reduce((sum, item) => {
      const returned = job.rawReturns.find((line) => line.rawId === item.rawId);
      return sum + Number(item.unitCost || 0) * (Number(returned?.usedQty || 0) + Number(returned?.wasteQty || 0));
    }, 0);

    const units = job.outputs.reduce(
      (n, o) =>
        n +
        o.goodQty *
          (job.costBasis === 'AREA'
            ? Number(this.data.finishedProducts.find((p) => p.id === o.productId)?.sqftPerSheet || 32)
            : 1),
      0
    );
    const unitCost = units ? (rawCost + job.charge + Number(job.overhead || 0)) / units : 0;
    const finishedProducts = this.data.finishedProducts.map((item) => {
      const added = additions.get(item.id) || 0;
      if (!added) return item;
      const oldQty = Number(item.sheetStock || 0);
      const sqft = Number(item.sqftPerSheet || 32);
      const oldCost = oldQty * sqft * Number(item.prodCostPerSqFt || 0);
      return {
        ...item,
        sheetStock: oldQty + added,
        prodCostPerSqFt: ratePrecision(
          (oldCost + added * unitCost * (job.costBasis === 'AREA' ? sqft : 1)) / ((oldQty + added) * sqft)
        ),
      };
    });
    const contractors = this.data.contractors.map((item) =>
      item.id === job.contractorId ? { ...item, balance: round2(Number(item.balance || 0) + job.charge) } : item
    );
    const updated = {
      ...job,
      status: contractorSettlement(this.data, job).net === 0 ? 'SETTLED' : 'APPROVED',
      approvedOn: todayISO(),
      rawCost: round2(rawCost),
      ...(warnings.length ? { productionReview: {
        warnings, reason: String(reviewReason || '').trim(),
        status: String(reviewReason || '').trim() ? 'CONFIRMED' : 'UNCONFIRMED',
        ...(String(reviewReason || '').trim() ? { reviewedOn: todayISO() } : {})
      } } : {}),
    };
    this._save({
      ...this.data,
      finishedProducts,
      contractors,
      contractJobs: this.data.contractJobs.map((item) => (item.id === jobId ? updated : item)),
    });
    return updated;
  }

  payContractor({ jobId, amount, mode = 'Bank' }) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    const paid = Number(amount);
    if (!job || job.status !== 'APPROVED') throw new Error('Choose an approved job with a pending payout.');
    const settlement = contractorSettlement(this.data, job);
    if (!Number.isFinite(paid) || paid <= 0 || round2(paid) !== paid || paid > settlement.payable) {
      throw new Error('Payment exceeds the net payable balance after advances and deductions, or the amount is invalid.');
    }
    const nextPaid = round2(Number(job.paidAmount || 0) + paid);
    const updated = { ...job, paidAmount: nextPaid, status: round2(settlement.net - paid) === 0 ? 'SETTLED' : 'APPROVED' };
    const payment = { id: this._id(), jobId, contractorId: job.contractorId, amount: paid, mode, date: todayISO() };
    this._save({
      ...this.data,
      contractors: this.data.contractors.map((item) =>
        item.id === job.contractorId ? { ...item, balance: round2(item.balance - paid) } : item
      ),
      contractJobs: this.data.contractJobs.map((item) => (item.id === jobId ? updated : item)),
      contractorPayments: [payment, ...(this.data.contractorPayments || [])],
    });
    return payment;
  }

  recordContractorAdjustment({ contractorId, jobId = '', type = 'ADVANCE', amount, mode = 'Cash', note = '' }) {
    const contractor = (this.data.contractors || []).find((c) => c.id === contractorId);
    if (!contractor) throw new Error('Choose a contractor.');
    if (!['ADVANCE', 'DEDUCTION'].includes(type)) throw new Error('Choose advance or deduction.');
    const val = Number(amount);
    if (!Number.isFinite(val) || val <= 0 || round2(val) !== val)
      throw new Error('Enter a valid positive amount with at most two decimals.');
    const job = jobId
      ? (this.data.contractJobs || []).find((item) => item.id === jobId && item.contractorId === contractorId)
      : null;
    if (jobId && (!job || job.status !== 'APPROVED' || val > contractorSettlement(this.data, job).net)) {
      throw new Error('Choose an approved job for this contractor and keep the adjustment within its net balance.');
    }
    const entry = {
      id: this._id(),
      contractorId,
      jobId: jobId || '',
      type,
      amount: round2(val),
      mode: mode || 'Cash',
      note: String(note || '').trim(),
      date: todayISO(),
    };
    const adjusted = { ...this.data, contractorAdvances: [entry, ...(this.data.contractorAdvances || [])] };
    if (job && contractorSettlement(adjusted, job).net === 0) {
      adjusted.contractJobs = this.data.contractJobs.map((item) => (item.id === jobId ? { ...item, status: 'SETTLED' } : item));
    }
    this._save(adjusted);
    return entry;
  }

  allocateContractorAdjustment({ adjustmentId, jobId }) {
    const entry = (this.data.contractorAdvances || []).find((item) => item.id === adjustmentId);
    if (!entry || entry.jobId) throw new Error('Choose an unallocated adjustment.');
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId && item.contractorId === entry.contractorId);
    if (!job || job.status !== 'APPROVED' || Number(entry.amount) > contractorSettlement(this.data, job).net) {
      throw new Error('Choose an approved job for this contractor with enough net balance.');
    }
    const allocated = { ...entry, jobId };
    const adjusted = {
      ...this.data,
      contractorAdvances: this.data.contractorAdvances.map((item) => (item.id === entry.id ? allocated : item)),
    };
    if (contractorSettlement(adjusted, job).net === 0) {
      adjusted.contractJobs = this.data.contractJobs.map((item) => (item.id === job.id ? { ...item, status: 'SETTLED' } : item));
    }
    this._save(adjusted);
    return allocated;
  }

  addInquiry({ name, phone, city = '', product = '', grade = '', size = '', qty = 0, note = '' }) {
    const cleanName = String(name || '').trim();
    const cleanPhone = mobileDigits(phone);
    if (!cleanName) throw new Error('Enter your name.');
    if (!/^\+?[\d ()-]+$/.test(String(phone ?? '').trim()) || !/^[6-9]\d{9}$/.test(cleanPhone) || /^(\d)\1{9}$/.test(cleanPhone)) {
      throw new Error('Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9. Do not repeat the same digit ten times.');
    }
    const existing = this.data.inquiries || [];
    const id = this._id();
    let sequence = existing.reduce((max, inq) => {
      const match = /^INQ-S-(\d+)$/.exec(String(inq.number || ''));
      const n = Number(match?.[1]);
      return Number.isSafeInteger(n) && n > max ? n : max;
    }, 0) + 1;
    while (existing.some((inq) => inq.number === 'INQ-S-' + sequence)) sequence++;
    const entry = {
      id,
      number: 'INQ-S-' + sequence,

      date: todayISO(),
      name: cleanName,
      phone: cleanPhone,
      city: String(city || '').trim(),
      product: String(product || '').trim() || 'Plywood / Flush Door',
      grade: String(grade || '').trim() || 'Standard',
      size: String(size || '').trim() || '8x4',
      qty: Math.max(0, Math.round(Number(qty || 0))),
      note: String(note || '').trim(),
      status: 'NEW',
    };
    this._save({ ...this.data, inquiries: [entry, ...existing] });
    return entry;
  }

  updateInquiryStatus(id, status, quotationId = '') {
    const inquiry = (this.data.inquiries || []).find((row) => row.id === id);
    if (!inquiry) throw Error('Choose an existing enquiry.');
    if (status === 'QUOTED') {
      const quote = (this.data.quotations || []).find((q) => q.id === (quotationId || inquiry.quotationId));
      if (!quote || quote.sourceInquiryId !== inquiry.id || (inquiry.quotationId && inquiry.quotationId !== quote.id))
        throw Error('Save the linked quotation before marking the enquiry as quoted.');
      quotationId = quote.id;
    }
    const inquiries = (this.data.inquiries || []).map((inq) =>
      inq.id === id ? { ...inq, status, ...(quotationId ? { quotationId } : {}) } : inq
    );
    this._save({ ...this.data, inquiries });
  }

  classifyRejectedGoods({ jobId, productId, qty, outcome, reason }) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    if (!job || !['APPROVED', 'SETTLED'].includes(job.status))
      throw new Error('Approve the contractor job before classifying rejects.');
    if (!['SCRAP', 'REWORK'].includes(outcome)) throw new Error('Choose scrap or rework.');
    if (!String(reason || '').trim()) throw new Error('Enter the quality reason.');
    const rejected = job.outputs
      .filter((item) => item.productId === productId)
      .reduce((sum, item) => sum + Number(item.rejectedQty || 0), 0);
    const classified = (this.data.qualityDispositions || [])
      .filter((item) => item.jobId === jobId && item.productId === productId)
      .reduce((sum, item) => sum + Number(item.qty || 0), 0);
    const count = Number(qty);
    if (!Number.isSafeInteger(count) || count <= 0 || count > rejected - classified) {
      throw new Error('Quantity exceeds unclassified rejected sheets.');
    }
    const record = {
      id: this._id(),
      jobId,
      productId,
      qty: count,
      outcome,
      status: outcome === 'SCRAP' ? 'CLOSED' : 'OPEN',
      reason: reason.trim(),
      date: todayISO(),
    };
    this._save({ ...this.data, qualityDispositions: [record, ...(this.data.qualityDispositions || [])] });
    return record;
  }

  completeRework({ dispositionId, recoveredQty, scrapQty, additionalCost = 0, note = '' }) {
    const record = (this.data.qualityDispositions || []).find((item) => item.id === dispositionId);
    if (!record || record.outcome !== 'REWORK' || record.status !== 'OPEN') throw new Error('Choose an open rework record.');
    const recovered = Number(recoveredQty);
    const scrap = Number(scrapQty);
    const cost = Number(additionalCost);
    if (
      !Number.isSafeInteger(recovered) ||
      !Number.isSafeInteger(scrap) ||
      recovered < 0 ||
      scrap < 0 ||
      recovered + scrap !== record.qty ||
      !Number.isFinite(cost) ||
      cost < 0
    ) {
      throw new Error('Recovered and scrapped sheets must equal the rework quantity; cost must be valid.');
    }
    const product = this.data.finishedProducts.find((item) => item.id === record.productId);
    if (!product) throw new Error('Finished product no longer exists.');
    const oldQty = Number(product.sheetStock || 0);
    const area = Number(product.sqftPerSheet || 32);
    const oldRate = Number(product.prodCostPerSqFt || 0);
    const newRate = recovered ? ratePrecision((oldQty * area * oldRate + cost) / ((oldQty + recovered) * area)) : oldRate;
    const updated = {
      ...record,
      status: 'CLOSED',
      recoveredQty: recovered,
      scrapQty: scrap,
      additionalCost: round2(cost),
      completedOn: todayISO(),
      completionNote: String(note || '').trim(),
    };
    this._save({
      ...this.data,
      qualityDispositions: this.data.qualityDispositions.map((item) => (item.id === dispositionId ? updated : item)),
      finishedProducts: this.data.finishedProducts.map((item) =>
        item.id === product.id ? { ...item, sheetStock: oldQty + recovered, prodCostPerSqFt: newRate } : item
      ),
    });
    return updated;
  }

  // ── Finished Goods Stock ──
  addFinishedProduct(item) {
    if (
      !item.name?.trim() ||
      !(Number(item.sqftPerSheet ?? 32) > 0) ||
      !Number.isSafeInteger(Number(item.sheetStock || 0)) ||
      Number(item.sheetStock) < 0
    )
      throw Error('Check size and opening pieces.');
    if (item.grade === 'DOOR' && !item.doorType?.trim()) throw Error('Choose or enter a door type.');
    if (['ratePerSqFt', 'prodCostPerSqFt'].some((k) => !Number.isFinite(Number(item[k] || 0)) || Number(item[k] || 0) < 0))
      throw Error('Enter valid non-negative rates.');
    if (item.grade === 'FLUSH-DOOR') throw Error('Use Door family and select Flush as the door type.');
    const isDoor = item.grade === 'DOOR';
    const specs = Object.fromEntries(
      ['doorType', 'frame', 'filling', 'face', 'finish', 'design'].map((k) => [k, isDoor ? String(item[k] || '').trim() : ''])
    );
    const newItem = {
      id: this._id(),
      name: item.name.trim(),
      ...specs,
      grade: item.grade || 'MR-COM',
      thickness: item.thickness || '18mm',
      sizeId: item.sizeId || '8x4',
      sqftPerSheet: Number(item.sqftPerSheet || 32),
      sheetStock: Math.max(0, Number(item.sheetStock || 0)),
      minStock: checkNumber(item.minStock === '' ? 50 : (item.minStock ?? 50), 'minimum stock'),
      ratePerSqFt: Math.max(0, Number(item.ratePerSqFt || 0)),
      prodCostPerSqFt: Math.max(0, Number(item.prodCostPerSqFt || 0)),
      godown: item.godown || 'Shed A • Rack 1',
      skuCode: String(item.skuCode || '')
        .trim()
        .toUpperCase(),
      hsnCode: String(item.hsnCode || this.data.settings.hsnCode || '').trim(),
      createdOn: todayISO(),
      openingStock: Number(item.sheetStock || 0),
    };
    if (
      this.data.finishedProducts.some(
        (p) => productKey(p) === productKey(newItem) || (newItem.skuCode && p.skuCode?.toUpperCase() === newItem.skuCode)
      )
    )
      throw Error('This SKU or specification already exists. Use a stock adjustment instead.');
    if (!newItem.skuCode) {
      let seq = this.data.finishedProducts.length + 1;
      const codes = new Set(this.data.finishedProducts.map((p) => String(p.skuCode || '').toUpperCase()));
      do {
        newItem.skuCode = 'SKU-' + String(seq++).padStart(5, '0');
      } while (codes.has(newItem.skuCode));
    }
    this._save({
      ...this.data,
      finishedProducts: [newItem, ...this.data.finishedProducts],
    });
  }

  adjustFinishedStock(productId, deltaSheets, reason) {
    const product = this.data.finishedProducts.find((item) => item.id === productId);
    const delta = Number(deltaSheets);
    if (!product || !Number.isSafeInteger(delta) || delta === 0) throw new Error('Enter a valid whole-sheet adjustment.');
    if (!String(reason || '').trim()) throw new Error('Enter a stock adjustment reason.');
    const before = Number(product.sheetStock || 0);
    if (before + delta < 0) throw new Error('Stock adjustment would make stock negative.');
    const adjustment = {
      id: this._id(),
      productId,
      productName: product.name,
      date: todayISO(),
      delta,
      before,
      after: before + delta,
      reason: reason.trim(),
    };
    this._save({
      ...this.data,
      finishedProducts: this.data.finishedProducts.map((item) =>
        item.id === productId ? { ...item, sheetStock: before + delta } : item
      ),
      stockAdjustments: [adjustment, ...(this.data.stockAdjustments || [])],
    });
    return adjustment;
  }

  updateFinishedRate(productId, ratePerSqFt) {
    const rate = checkNumber(ratePerSqFt, 'selling rate', 0.01);
    if (!this.data.finishedProducts.some((item) => item.id === productId)) throw Error('Choose an existing product.');
    const finishedProducts = this.data.finishedProducts.map((fp) =>
      fp.id === productId ? { ...fp, ratePerSqFt: rate } : fp
    );
    this._save({ ...this.data, finishedProducts });
  }

  // ── Parties, Payments, Quotations, Dual Bills & Credit Note Returns ──
  addParty(party) {
    if (!party.name?.trim()) throw Error('Enter the customer name.');
    const phone = contactMobile(party.phone, this.data.parties, 'Customer');
    const created = {
      id: this._id(),
      name: party.name.trim(),
      phone,
      city: (party.city || '').trim(),
      gstin: (party.gstin || '').trim().toUpperCase(),
      creditLimit: Math.max(0, Number(party.creditLimit || 200000)),
      creditDays: Math.max(0, Math.round(Number(party.creditDays || 0))),
      balance: Math.max(0, Number(party.balance || 0)),
      openingBalance: Math.max(0, Number(party.balance || 0)),
    };
    this._save({ ...this.data, parties: [created, ...this.data.parties] });
    return created;
  }

  receivePartyPayment({ partyId, amount, mode = 'Cash / UPI', note = '', billId }) {
    const { bills, parties, allocations, openingApplied } = applyReceipt(this.data, partyId, amount, billId);
    const party = parties.find((p) => p.id === partyId);
    const receipt = {
      id: this._id(),
      partyId,
      partyName: party.name,
      date: todayISO(),
      amount: Number(amount),
      mode,
      allocations,
      openingApplied,
      note: note.trim() || 'Ledger Receipt',
    };
    this._save({ ...this.data, bills, parties, partyPayments: [receipt, ...this.data.partyPayments] });
    return receipt;
  }
  collectBillDue({ billId, amount, mode }) {
    const bill = this.data.bills.find((b) => b.id === billId);
    if (!bill || bill.status === 'VOID') throw Error('Choose an active invoice.');
    if (Number(amount) > dueFor(this.data, bill)) throw Error('Payment exceeds the invoice balance.');
    return this.receivePartyPayment({ partyId: bill.partyId, billId, amount, mode, note: 'Against ' + bill.billNumber });
  }

  _normalizeSalesDocument(input, type) {
    const party = this.data.parties.find((item) => item.id === input.partyId);
    if (!party || !/^\d{10}$/.test(String(party.phone || '').replace(/\D/g, ''))) {
      throw new Error('Select a registered customer with a 10-digit mobile number.');
    }
    if (!Array.isArray(input.items) || !input.items.length) throw new Error('Add at least one product.');
    const items = input.items.map((line) => {
      const product = this.data.finishedProducts.find((item) => item.id === line.productId);
      const qty = Number(line.qty);
      const rate = line.ratePerSqFt == null || String(line.ratePerSqFt).trim() === '' ? NaN : Number(line.ratePerSqFt);
      const discount = Number(line.discountPct || 0);
      if (
        !product ||
        !Number.isSafeInteger(qty) ||
        qty <= 0 ||
        !Number.isFinite(rate) ||
        rate < 0 ||
        !Number.isFinite(discount) ||
        discount < 0 ||
        discount > 100
      ) {
        throw new Error('Enter valid product, whole-sheet quantity, rate and discount.');
      }
      return {
        productId: product.id,
        unitCostAtSale: Number(product.prodCostPerSqFt || 0),
        productType: /DOOR/i.test(String(product.grade || '')) ? 'Door' : 'Plywood',
        name: [
          product.name,
          product.thickness,
          product.doorType,
          product.design,
          product.finish,
          product.frame,
          product.filling,
          product.face,
        ]
          .filter(Boolean)
          .join(' • '),
        skuCode: product.skuCode || product.id,
        hsnCode: product.hsnCode || this.data.settings.hsnCode || '',
        specifications: Object.fromEntries(
          ['doorType', 'frame', 'filling', 'face', 'finish', 'design', 'grade'].map((k) => [k, product[k] || ''])
        ),
        sizeId: product.sizeId,
        sqftPerSheet: Number(product.sqftPerSheet || 32),
        qty,
        ratePerSqFt: rate,
        discountPct: discount,
        ...calcItemTotals({ sheets: qty, sqftPerSheet: product.sqftPerSheet, ratePerSqFt: rate, discountPct: discount }),
      };
    });
    const freeGoodsReason = String(input.freeGoodsReason || '').trim();
    if (items.some((line) => line.taxable === 0) && !freeGoodsReason)
      throw Error('Enter the reason for any free or fully discounted product.');
    const loadingCharges = Number(input.loadingCharges || 0);
    const freightCharges = Number(input.freightCharges || 0);
    const gstRate = type === 'NON_GST' ? 0 : Number(input.gstRate ?? this.data.settings.defaultGstRate);
    if (![loadingCharges, freightCharges, gstRate].every((n) => Number.isFinite(n) && n >= 0) || gstRate > 100) {
      throw new Error('Enter valid freight, loading and GST rate.');
    }
    const taxMode = input.taxMode === 'INTER' ? 'INTER' : 'INTRA';
    const totals = calcBillTotals({
      items,
      billType: type === 'NON_GST' ? 'NON_GST' : 'GST',
      gstRate,
      taxMode,
      loadingCharges,
      freightCharges,
    });
    const date = input.date || todayISO();
    validateMovementDate(date, '2000-01-01');
    return {
      vehicleNo: String(input.vehicleNo || '')
        .trim()
        .toUpperCase(),
      lrNumber: String(input.lrNumber || '').trim(),
      hsnCode: String(this.data.settings.hsnCode || ''),
      ewayBill: type === 'GST' ? String(input.ewayBill || '') : '',
      paymentMode: input.paymentMode,
      sourceQuoteId: input.sourceQuoteId,
      sourceOrderId: input.sourceOrderId,
      issuer: snapshotInvoiceIssuer(this.data.settings),
      issuerProfileWarnings: missingInvoiceIssuerFields(this.data.settings, type !== 'NON_GST'),
      ...(freeGoodsReason ? { freeGoodsReason } : {}),
      billType: type,
      partyId: party.id,
      partyName: party.name,
      partyCity: party.city,
      partyGstin: party.gstin,
      date,
      items,
      loadingCharges,
      freightCharges,
      gstRate,
      taxMode,
      ...totals,
    };
  }

  createQuotation(quoteInput) {
    const normalized = this._normalizeSalesDocument(quoteInput, 'QUOTE');
    const sourceInquiryId = quoteInput.sourceInquiryId;
    const inquiry = (this.data.inquiries || []).find((row) => row.id === sourceInquiryId);
    if (sourceInquiryId) {
      if (!inquiry || inquiry.quotationId || this.data.quotations.some((q) => q.sourceInquiryId === sourceInquiryId))
        throw Error('This enquiry already has a quotation or is no longer available.');
      const party = this.data.parties.find((p) => p.id === normalized.partyId);
      if (mobileDigits(party?.phone) !== mobileDigits(inquiry.phone))
        throw Error('The enquiry belongs to a different customer. Choose its registered customer.');
    }
    const settings = { ...this.data.settings };
    const quotePrefix = settings.quotePrefix || 'QT-26-';
    const seq = allocateQuoteNumber(this.data, quotePrefix, checkNumber(settings.nextQuoteNum || 301, 'quote sequence', 1));
    const billNumber = `${quotePrefix}${seq}`;
    settings.nextQuoteNum = Number(seq) + 1;

    const newQuote = {
      ...normalized,
      id: this._id(),
      billType: 'QUOTE',
      billNumber,
      ...(sourceInquiryId ? { sourceInquiryId } : {}),
      paidAmount: 0,
      status: 'OPEN',
    };

    this._save({
      ...this.data,
      settings,
      quotations: [newQuote, ...(this.data.quotations || [])],
      inquiries: inquiry
        ? (this.data.inquiries || []).map((entry) => entry.id === inquiry.id
          ? { ...entry, status: 'QUOTED', quotationId: newQuote.id, quotationNumber: newQuote.billNumber } : entry)
        : this.data.inquiries,
    });
    return newQuote;
  }

  convertQuotationToBill(quoteId, targetType = 'GST') {
    const q = (this.data.quotations || []).find((x) => x.id === quoteId);
    if (!q || q.status !== 'OPEN') throw new Error('Only an open quotation can be converted directly.');

    // Recalculate totals strictly for GST vs NON_GST
    const isGst = targetType === 'GST';
    const taxBase = round2(Number(q.subTaxable || 0) + Number(q.loadingCharges || 0) + Number(q.freightCharges || 0));
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    const gstRate = isGst ? Number(q.gstRate ?? this.data.settings.defaultGstRate ?? 18) : 0;
    if (isGst) {
      const totalTax = round2((taxBase * gstRate) / 100);
      if (q.taxMode === 'INTER') igst = totalTax;
      else {
        cgst = round2(totalTax / 2);
        sgst = round2(totalTax - cgst);
      }
    }
    const totalTaxAmt = round2(cgst + sgst + igst);
    const exactTotal = round2(taxBase + totalTaxAmt);
    const grandTotal = Math.round(exactTotal);

    const created = this.createBill({
      ...q,
      sourceQuoteId: quoteId,
      billType: targetType,
      date: todayISO(),
      gstRate,
      cgst,
      sgst,
      igst,
      totalTaxAmt,
      roundOff: round2(grandTotal - exactTotal),
      grandTotal,
      paidAmount: 0,
      paymentMode: 'Credit / Pending',
    });

    return created;
  }

  createSalesOrderFromQuote(quoteId, { deliveryDate = todayISO(), note = '' } = {}) {
    const quote = (this.data.quotations || []).find((item) => item.id === quoteId);
    if (!quote || quote.status !== 'OPEN') throw new Error('Choose an open quotation.');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) ||
      !Number.isFinite(Date.parse(`${deliveryDate}T00:00:00Z`)) ||
      deliveryDate < quote.date
    ) {
      throw new Error('Enter a valid delivery date on or after the quotation.');
    }
    const number = `SO-${(this.data.salesOrders || []).length + 1}`;
    const order = {
      ...quote,
      id: this._id(),
      quoteId: quote.id,
      quoteNumber: quote.billNumber,
      orderNumber: number,
      issuer: snapshotInvoiceIssuer(this.data.settings),
      issuerProfileWarnings: missingInvoiceIssuerFields(this.data.settings, true),
      date: todayISO(),
      deliveryDate,
      note: String(note || '').trim(),
      status: 'OPEN',
    };
    this._save({
      ...this.data,
      salesOrders: [order, ...(this.data.salesOrders || [])],
      quotations: this.data.quotations.map((item) =>
        item.id === quoteId ? { ...item, status: 'ORDERED', orderNumber: number } : item
      ),
    });
    return order;
  }

  cancelSalesOrder(orderId, reason) {
    const order = (this.data.salesOrders || []).find((item) => item.id === orderId);
    if (!order || order.status !== 'OPEN') throw new Error('Only an open sales order can be cancelled.');
    if (!String(reason || '').trim()) throw new Error('Enter a cancellation reason.');
    this._save({
      ...this.data,
      salesOrders: this.data.salesOrders.map((item) =>
        item.id === orderId ? { ...item, status: 'CANCELLED', cancelReason: reason.trim(), cancelledOn: todayISO() } : item
      ),
      quotations: this.data.quotations.map((item) =>
        item.id === order.quoteId ? { ...item, status: 'OPEN', orderNumber: '' } : item
      ),
    });
  }

  convertSalesOrderToBill(orderId, targetType = 'GST') {
    const order = (this.data.salesOrders || []).find((item) => item.id === orderId);
    if (!order || order.status !== 'OPEN') throw new Error('Choose an open sales order.');
    return this.createBill({
      ...order,
      billType: targetType,
      sourceOrderId: order.id,
      sourceQuoteId: undefined,
      date: todayISO(),
      paidAmount: 0,
      paymentMode: 'Credit / Pending',
    });
  }

  createBill(billInput) {
    if (!['GST', 'NON_GST'].includes(billInput.billType)) {
      throw new Error('Select a GST or Non-GST bill.');
    }
    const normalized = this._normalizeSalesDocument(billInput, billInput.billType);
    const sourceQuote = billInput.sourceQuoteId
      ? (this.data.quotations || []).find((quote) => quote.id === billInput.sourceQuoteId)
      : null;
    if (billInput.sourceQuoteId && (!sourceQuote || sourceQuote.status === 'CONVERTED')) {
      throw new Error('This quotation is no longer available for conversion.');
    }
    const sourceOrder = billInput.sourceOrderId
      ? (this.data.salesOrders || []).find((order) => order.id === billInput.sourceOrderId)
      : null;
    if (billInput.sourceOrderId && (!sourceOrder || sourceOrder.status !== 'OPEN')) {
      throw new Error('This sales order is no longer available for billing.');
    }

    const qtyByProd = {};
    for (const item of normalized.items) {
      const qty = Number(item.qty);
      if (!Number.isSafeInteger(qty) || qty <= 0) {
        throw new Error('Each billed sheet quantity must be a positive whole number.');
      }
      const product = this.data.finishedProducts.find((fp) => fp.id === item.productId);
      if (!product) {
        throw new Error('A billed product is no longer in the godown.');
      }
      qtyByProd[item.productId] = (qtyByProd[item.productId] || 0) + qty;
    }
    for (const product of this.data.finishedProducts) {
      const required = qtyByProd[product.id] || 0;
      if (required > Number(product.sheetStock || 0)) {
        throw new Error(`${product.name} needs ${required} sheets. Available stock is ${product.sheetStock || 0}.`);
      }
    }

    assertStockAvailableOnDate(this.data, normalized.date, qtyByProd);
    const isGst = billInput.billType === 'GST';
    const settings = { ...this.data.settings };
    const prefix = isGst ? settings.gstPrefix : settings.nonGstPrefix;
    const seq = allocateInvoiceNumber(this.data, prefix, isGst ? settings.nextGstNum : settings.nextNonGstNum);
    const billNumber = `${prefix}${seq}`;

    if (isGst) settings.nextGstNum = Number(seq) + 1;
    else settings.nextNonGstNum = Number(seq) + 1;

    const finishedProducts = this.data.finishedProducts.map((fp) =>
      qtyByProd[fp.id] ? { ...fp, sheetStock: Number(fp.sheetStock || 0) - qtyByProd[fp.id] } : fp
    );

    const grandTotal = Number(normalized.grandTotal || 0);
    const paidAmount = Number(billInput.paidAmount || 0);
    if (/^credit\b/i.test(String(billInput.paymentMode || '').trim()) && paidAmount !== 0)
      throw Error('Credit sales must have zero payment. Choose the actual receipt mode for a partial payment.');
    if (!Number.isFinite(paidAmount) || paidAmount !== round2(paidAmount) || paidAmount < 0 || paidAmount > grandTotal) {
      throw new Error('Payment exceeds the invoice total.');
    }
    const dueAdded = round2(Math.max(0, grandTotal - paidAmount));
    const status = paidAmount >= grandTotal ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

    const party = this.data.parties.find((item) => item.id === normalized.partyId);
    const creditLimit = Number.isFinite(Number(party.creditLimit)) ? Number(party.creditLimit) : Infinity;
    if (dueAdded + Number(party.balance || 0) > creditLimit) {
      throw new Error('The invoice would exceed the customer credit limit.');
    }
    const parties = this.data.parties.map((p) =>
      p.id === billInput.partyId && dueAdded > 0 ? { ...p, balance: round2(Number(p.balance || 0) + dueAdded) } : p
    );

    const newBill = {
      ...normalized,
      id: this._id(),
      billNumber,
      paidAmount,
      status,
    };

    const nextPayments =
      paidAmount > 0
        ? [
            {
              id: this._id(),
              partyId: billInput.partyId,
              partyName: party.name,
              billId: newBill.id,
              date: billInput.date || todayISO(),
              amount: paidAmount,
              mode: billInput.paymentMode || 'Cash',
              note: `Advance/Paid on ${billNumber}`,
            },
            ...(this.data.partyPayments || []),
          ]
        : this.data.partyPayments || [];

    this._save({
      ...this.data,
      settings,
      finishedProducts,
      parties,
      bills: [newBill, ...this.data.bills],
      quotations: sourceQuote
        ? (this.data.quotations || []).map((quote) =>
            quote.id === sourceQuote.id ? { ...quote, status: 'CONVERTED', convertedBillNo: billNumber } : quote
          )
        : sourceOrder?.quoteId
          ? this.data.quotations.map((quote) =>
              quote.id === sourceOrder.quoteId ? { ...quote, status: 'CONVERTED', convertedBillNo: billNumber } : quote
            )
          : this.data.quotations,
      salesOrders: sourceOrder
        ? this.data.salesOrders.map((order) => (order.id === sourceOrder.id ? { ...order, status: 'BILLED', billNumber } : order))
        : this.data.salesOrders,
      partyPayments: nextPayments,
    });
    return newBill;
  }

  createShipment({ billId, items, date, vehicleNo, transporter, lrNumber = '', note = '' }) {
    const bill = this.data.bills.find((item) => item.id === billId);
    if (!bill || bill.status === 'VOID') throw new Error('Choose an active invoice.');
    validateMovementDate(date, bill.date);
    if (!String(vehicleNo || '').trim() || !String(transporter || '').trim()) {
      throw new Error('Vehicle and transporter are required.');
    }
    const available = new Map(dispatchLines(bill, this.data.creditNotes).map((line) => [line.productId, line.available]));
    const quantities = new Map();
    for (const item of items || []) {
      const qty = Number(item.qty);
      if (!available.has(item.productId) || !Number.isSafeInteger(qty) || qty <= 0) {
        throw new Error('Enter a positive whole-sheet quantity for a billed product.');
      }
      quantities.set(item.productId, (quantities.get(item.productId) || 0) + qty);
    }
    if (!quantities.size) throw new Error('Add at least one product to dispatch.');
    for (const [productId, qty] of quantities) {
      if (qty > available.get(productId)) throw new Error('Dispatch exceeds undelivered billed sheets.');
    }
    const shipment = {
      id: this._id(),
      number: `${bill.billNumber}-D${(bill.shipments || []).length + 1}`,
      date,
      status: 'DISPATCHED',
      vehicleNo: vehicleNo.trim().toUpperCase(),
      transporter: transporter.trim(),
      lrNumber: lrNumber.trim(),
      note: note.trim(),
      items: [...quantities].map(([productId, qty]) => ({ productId, qty })),
    };
    this._save({
      ...this.data,
      bills: this.data.bills.map((item) =>
        item.id === billId ? { ...item, shipments: [...(item.shipments || []), shipment] } : item
      ),
    });
    return shipment;
  }

  confirmDelivery({ billId, shipmentId, date, receivedBy, proofNote = '' }) {
    const bill = this.data.bills.find((item) => item.id === billId);
    const shipment = bill?.shipments?.find((item) => item.id === shipmentId);
    if (!bill || bill.status === 'VOID' || !shipment || shipment.status !== 'DISPATCHED') {
      throw new Error('Choose a dispatched shipment.');
    }
    validateMovementDate(date, shipment.date);
    if (!String(receivedBy || '').trim()) throw new Error('Enter who received the goods.');
    const updated = {
      ...shipment,
      status: 'DELIVERED',
      deliveredOn: date,
      receivedBy: receivedBy.trim(),
      proofNote: proofNote.trim(),
    };
    this._save({
      ...this.data,
      bills: this.data.bills.map((item) =>
        item.id === billId
          ? { ...item, shipments: item.shipments.map((entry) => (entry.id === shipmentId ? updated : entry)) }
          : item
      ),
    });
    return updated;
  }

  cancelShipment({ billId, shipmentId, reason }) {
    const bill = this.data.bills.find((item) => item.id === billId);
    const shipment = bill?.shipments?.find((item) => item.id === shipmentId);
    if (!bill || bill.status === 'VOID' || !shipment || shipment.status !== 'DISPATCHED') {
      throw new Error('Only an undelivered shipment can be cancelled.');
    }
    if (!String(reason || '').trim()) throw new Error('Enter the cancellation reason.');
    const updated = { ...shipment, status: 'CANCELLED', cancelledOn: todayISO(), cancelReason: reason.trim() };
    this._save({
      ...this.data,
      bills: this.data.bills.map((item) =>
        item.id === billId
          ? { ...item, shipments: item.shipments.map((entry) => (entry.id === shipmentId ? updated : entry)) }
          : item
      ),
    });
    return updated;
  }

  createCreditNoteReturn({ origBillId, includeCharges = false, returnQtyByProduct, reason = 'Damaged / Wrong Size Return' }) {
    const bill = this.data.bills.find((b) => b.id === origBillId);
    if (!bill || bill.status === 'VOID') throw Error('Select an active bill.');

    const remainingByProduct = Object.fromEntries(
      dispatchLines(bill, this.data.creditNotes).map((line) => [line.productId, line.returnable])
    );
    for (const [productId, value] of Object.entries(returnQtyByProduct)) {
      const requested = Number(value || 0);
      if (!Number.isSafeInteger(requested) || requested < 0 || requested > (remainingByProduct[productId] || 0)) {
        throw new Error('Return quantity exceeds the sheets still eligible on this invoice.');
      }
    }

    const returnItems = valuedReturnLines(this.data, returnLines(bill, this.data.creditNotes, returnQtyByProduct));
    const priorNotes = this.data.creditNotes.filter((n) => n.origBillNumber === bill.billNumber);
    const addCharges = includeCharges ? round2(Number(bill.freightCharges || 0) + Number(bill.loadingCharges || 0)) : 0;
    if (includeCharges && (priorNotes.some((n) => n.returnedCharges > 0) || !addCharges))
      throw Error('No uncredited charges remain.');
    const subTaxable = round2(sum(returnItems, (i) => i.taxable) + addCharges);

    if (returnItems.length === 0) throw Error('Select at least one returnable piece.');

    const isGst = bill.billType === 'GST';
    const oldNotes = this.data.creditNotes.filter((n) => n.origBillNumber === bill.billNumber);
    const totalBase = round2(sum(oldNotes, (n) => n.subTaxable) + subTaxable);
    // Round each component cumulatively using the original invoice's split, so five part returns
    // settle exactly the original CGST, SGST and IGST rather than rounding each half again.
    const cumulativeTax = isGst ? round2((totalBase * Number(bill.gstRate ?? 18)) / 100) : 0;
    const fullBase = round2(Number(bill.subTaxable || 0) + Number(bill.freightCharges || 0) + Number(bill.loadingCharges || 0));
    const fullyCreditedBase = totalBase === fullBase;
    const targetCgst = isGst && bill.taxMode !== 'INTER'
      ? (fullyCreditedBase && bill.cgst != null ? round2(bill.cgst) : round2(cumulativeTax / 2)) : 0;
    const targetSgst = isGst && bill.taxMode !== 'INTER'
      ? (fullyCreditedBase && bill.sgst != null ? round2(bill.sgst) : round2(cumulativeTax - targetCgst)) : 0;
    const targetIgst = isGst && bill.taxMode === 'INTER'
      ? (fullyCreditedBase && bill.igst != null ? round2(bill.igst) : cumulativeTax) : 0;
    const cgst = round2(targetCgst - sum(oldNotes, (n) => n.cgst));
    const sgst = round2(targetSgst - sum(oldNotes, (n) => n.sgst));
    const igst = round2(targetIgst - sum(oldNotes, (n) => n.igst));
    const totalTaxAmt = round2(cgst + sgst + igst);
    if ([cgst, sgst, igst].some((tax) => tax < 0))
      throw Error('Previous tax return rounding needs reconciliation before issuing this credit note.');
    const cumulative = fullyCreditedBase ? Number(bill.grandTotal) : Math.round(round2(totalBase + targetCgst + targetSgst + targetIgst));
    const creditTotal = round2(Math.min(bill.grandTotal, cumulative) - sum(oldNotes, (n) => n.grandTotal));
    if (creditTotal < 0) throw Error('Existing credit exceeds invoice. Reconcile first.');

    // Restore the returned stock at its recorded invoice cost, not today's average.
    const finishedProducts = this.data.finishedProducts.map((fp) =>
      restoreFinishedValue(fp, returnItems.filter((line) => line.productId === fp.id))
    );

    const priorCredit = (this.data.creditNotes || [])
      .filter((note) => note.origBillNumber === bill.billNumber)
      .reduce((sum, note) => sum + Number(note.grandTotal || 0), 0);
    const billDue = Math.max(0, round2(Number(bill.grandTotal || 0) - Number(bill.paidAmount || 0) - priorCredit));
    const partyBalance = this.data.parties.find((p) => p.id === bill.partyId)?.balance || 0;
    if (billDue > round2(partyBalance)) throw Error('Reconcile earlier unallocated receipts before returning goods.');
    const appliedToBalance = Math.min(creditTotal, billDue);
    const refundDue = round2(creditTotal - appliedToBalance);
    // The paid portion becomes a refund liability; it is never silently erased.
    const parties = this.data.parties.map((p) =>
      p.id === bill.partyId ? { ...p, balance: Math.max(0, round2(Number(p.balance || 0) - appliedToBalance)) } : p
    );

    const settings = { ...this.data.settings };
    const cnPrefix = settings.cnPrefix || 'CN-26-';
    const seq = allocateCreditNoteNumber(this.data, cnPrefix, checkNumber(settings.nextCnNum || 401, 'credit note number', 1));
    const cnNumber = `${cnPrefix}${seq}`;
    settings.nextCnNum = Number(seq) + 1;

    const cn = {
      id: this._id(),
      billNumber: cnNumber,
      billType: 'CREDIT_NOTE',
      origBillNumber: bill.billNumber,
      origBillType: bill.billType,
      issuer: bill.issuer || null,
      returnedCharges: addCharges,
      date: todayISO(),
      partyId: bill.partyId,
      partyName: bill.partyName,
      partyCity: bill.partyCity,
      partyGstin: bill.partyGstin,
      taxMode: bill.taxMode,
      gstRate: bill.gstRate,
      hsnCode: bill.hsnCode,
      reason,
      fromTrackedDelivery: Boolean((bill.shipments || []).some((shipment) => shipment.status !== 'CANCELLED')),
      items: returnItems,
      subTaxable,
      cgst,
      sgst,
      igst,
      totalTaxAmt,
      grandTotal: creditTotal,
      paidAmount: creditTotal,
      appliedToBalance,
      refundDue,
      refundPaid: 0,
      status: 'CREDITED',
    };

    this._save({
      ...this.data,
      settings,
      finishedProducts,
      parties,
      bills: this.data.bills.map((b) =>
        b.id === bill.id ? { ...b, status: billDue <= creditTotal ? 'CREDITED' : b.status } : b
      ),
      creditNotes: [cn, ...(this.data.creditNotes || [])],
    });
    return cn;
  }

  payCustomerRefund({ creditNoteId, amount, mode = 'Bank' }) {
    const note = (this.data.creditNotes || []).find((item) => item.id === creditNoteId);
    const paid = Number(amount);
    if (
      !note ||
      !Number.isFinite(paid) ||
      paid <= 0 ||
      paid > round2(Number(note.refundDue || 0) - Number(note.refundPaid || 0))
    ) {
      throw new Error('Refund exceeds the credit note refund balance.');
    }
    const record = { id: this._id(), creditNoteId, partyId: note.partyId, amount: round2(paid), mode, date: todayISO() };
    this._save({
      ...this.data,
      creditNotes: this.data.creditNotes.map((item) =>
        item.id === creditNoteId ? { ...item, refundPaid: round2(Number(item.refundPaid || 0) + paid) } : item
      ),
      customerRefunds: [record, ...(this.data.customerRefunds || [])],
    });
    return record;
  }

  voidBill(billId, reason, actor) {
    const target = this.data.bills.find((b) => b.id === billId);
    if (!target || target.status === 'VOID') return;
    if ((target.shipments || []).some((shipment) => shipment.status !== 'CANCELLED')) {
      throw new Error('Cancel open dispatches before voiding. Delivered shipments cannot be voided.');
    }
    if (Number(target.paidAmount || 0) > 0)
      throw new Error('A paid invoice needs a documented refund or correction before voiding.');
    if (typeof reason !== 'string' || !reason.trim()) throw Error('A cancellation reason is required.');
    const restoreByProd = {};
    (target.items || []).forEach((it) => {
      restoreByProd[it.productId] = (restoreByProd[it.productId] || 0) + Number(it.qty || 0);
    });
    for (const note of this.data.creditNotes || []) {
      if (note.origBillNumber !== target.billNumber) continue;
      for (const item of note.items || []) {
        restoreByProd[item.productId] -= Number(item.qty || 0);
      }
    }

    const restoredLines = valuedReturnLines(this.data, returnLines(target, this.data.creditNotes, restoreByProd));
    const finishedProducts = this.data.finishedProducts.map((fp) =>
      restoreFinishedValue(fp, restoredLines.filter((line) => line.productId === fp.id))
    );

    const credited = (this.data.creditNotes || [])
      .filter((note) => note.origBillNumber === target.billNumber)
      .reduce((total, note) => total + Number(note.grandTotal || 0), 0);
    const unpaid = round2(Math.max(0, Number(target.grandTotal || 0) - Number(target.paidAmount || 0) - credited));
    const parties = this.data.parties.map((p) =>
      p.id === target.partyId && unpaid > 0 ? { ...p, balance: Math.max(0, round2(Number(p.balance || 0) - unpaid)) } : p
    );

    const bills = this.data.bills.map((b) =>
      b.id === billId
        ? { ...b, status: 'VOID', voidReason: String(reason).trim(), voidedOn: todayISO(), voidedBy: actor || 'Factory user' }
        : b
    );
    this._save({ ...this.data, finishedProducts, parties, bills });
  }

  // ── Employees, Daily Haziri, Advance Kharchi & Payroll ──

  assignWorker({ empId, date, task, hours, jobId = '', shift = 'Day' }) {
    const worker = this.data.employees.find((e) => e.id === empId);
    validateMovementDate(date, '2000-01-01');
    const qty = checkNumber(hours, 'hours', 0.01),
      rows = this.data.assignments || [];
    const job = this.data.contractJobs.find((j) => j.id === jobId);
    if (!worker || !task?.trim() || (jobId && !job)) throw Error('Choose a worker and a task.');
    if (job) validateMovementDate(date, job.date);
    if (['A', 'L'].includes(this.data.attendance?.[empId + '__' + date]?.status))
      throw Error('Absent or leave day. Correct attendance before assigning work.');
    validateWorkerHours(this.data, empId, date, this.data.attendance?.[empId + '__' + date]?.otHours, qty);
    const entry = {
      id: this._id(),
      empId,
      date,
      task: task.trim(),
      hours: qty,
      jobId,
      shift,
      sourceId: worker.sourceId || '',
      included: !!worker.inContract,
    };
    this._save({ ...this.data, assignments: [entry, ...rows] });
  }

  saveWorkRate({ contractorId, productId, unit, rate, task, quantity }) {
    if (
      !this.data.contractors.some((c) => c.id === contractorId) ||
      !this.data.finishedProducts.some((p) => p.id === productId) ||
      !unit?.trim() ||
      !task?.trim()
    )
      throw Error('Select a contractor, product, work and rate unit.');
    const row = {
      id: this._id(),
      contractorId,
      productId,
      unit: unit.trim().toLowerCase(),
      task: task.trim(),
      rate: checkNumber(rate, 'work rate'),
      date: todayISO(),
    };
    this._save({ ...this.data, workRates: [row, ...(this.data.workRates || [])] });
  }

  resolveCustody({ jobId, rawId, quantity, kind }) {
    const job = this.data.contractJobs.find((j) => j.id === jobId);
    const row = job?.rawReturns?.find((r) => r.rawId === rawId);
    const qty = checkNumber(quantity, 'balance', 0.01);
    if (
      job?.status !== 'RECEIVED' ||
      !row ||
      qty > Number(row.pendingQty || 0) ||
      !['returnedQty', 'usedQty', 'wasteQty'].includes(kind)
    )
      throw Error('Check outstanding material and quantity.');
    const changed = { ...row, pendingQty: round2(row.pendingQty - qty), [kind]: round2(row[kind] + qty) };
    const item = job.materials.find((m) => m.rawId === rawId);
    const rawMaterials = this.data.rawMaterials.map((r) =>
      kind === 'returnedQty' && r.id === rawId ? returnStock(r, qty, item.unitCost) : r
    );
    const updated = {
      ...job,
      rawReturns: job.rawReturns.map((r) => (r === row ? changed : r)),
      movements: [...(job.movements || []), { date: todayISO(), kind, qty, rawId }],
    };
    this._save({
      ...this.data,
      rawMaterials,
      purchaseBills: restoreLots(this.data.purchaseBills, job.materials, updated.rawReturns, job.rawReturns),
      contractJobs: this.data.contractJobs.map((j) => (j === job ? updated : j)),
    });
  }

  createChallan({ productId, qty, party, purpose, date, vehicle, reference = '', destination }) {
    validateMovementDate(date, '2000-01-01');
    const product = this.data.finishedProducts.find((p) => p.id === productId);
    const count = Number(qty);
    if (
      !product ||
      !Number.isSafeInteger(count) ||
      count <= 0 ||
      count > product.sheetStock ||
      !party?.trim() ||
      !destination?.trim() ||
      !vehicle?.trim() ||
      !purpose?.trim()
    )
      throw Error('Check recipient, destination, vehicle and available pieces.');
    assertStockAvailableOnDate(this.data, date, { [productId]: count });
    const list = this.data.challans || [];
    const row = {
      id: this._id(),
      number: 'DC-' + String(list.length + 1).padStart(5, '0'),
      productId,
      product: product.name + ' · ' + product.thickness + ' · ' + product.sizeId,
      qty: count,
      party: party.trim(),
      purpose,
      date,
      vehicle,
      reference,
      destination,
      status: 'OUT',
    };
    this._save({
      ...this.data,
      challans: [row, ...list],
      finishedProducts: this.data.finishedProducts.map((p) => (p === product ? { ...p, sheetStock: p.sheetStock - count } : p)),
    });
    return row;
  }
  cancelChallan({ id, reason, returned = false }) {
    const target = this.data.challans?.find((c) => c.id === id);
    if (!target || target.status !== 'OUT' || !reason?.trim()) throw Error('Select an open movement and enter a reason.');
    this._save({
      ...this.data,
      challans: this.data.challans.map((c) =>
        c === target ? { ...c, status: returned ? 'RETURNED' : 'CANCELLED', reason, closedOn: todayISO() } : c
      ),
      finishedProducts: this.data.finishedProducts.map((p) =>
        p.id === target.productId ? { ...p, sheetStock: p.sheetStock + target.qty } : p
      ),
    });
  }
  returnPurchase({ purchaseId, quantity, reason }) {
    const d = this.data,
      b = d.purchaseBills.find((p) => p.id === purchaseId),
      list = d.purchaseReturns || [];
    const item = d.rawMaterials.find((m) => m.id === b?.rawId);
    const qty = checkNumber(quantity, 'return quantity', 0.01);
    const prev = sum(list, (n) => (n.purchaseId === purchaseId ? n.qty : 0));
    const reserved = sum(d.purchaseBills, (r) => (r.rawId === b?.rawId ? r.drying?.remainingQty : 0));
    if (
      !b ||
      !item ||
      !reason?.trim() ||
      b.drying ||
      !b.supplierId ||
      qty > round2(b.qty - prev) ||
      qty > round2(item.stockQty - reserved)
    )
      throw Error('Choose an undried supplier receipt with sufficient unallocated stock.');
    const base = round2(qty * b.rate),
      tax = round2((base * Number(b.gstRate || 0)) / 100),
      total = round2(base + tax);
    // Reverse the returned material at the purchase rate. Freight remains a separate cost.
    const nextQty = round2(item.stockQty - qty);
    const valueAfter = round2(item.stockQty * item.avgCost - base);
    const nextAvg = nextQty ? ratePrecision(Math.max(0, valueAfter) / nextQty) : 0;
    const row = {
      valuationVariance: round2(valueAfter - nextQty * nextAvg),
      id: this._id(),
      number: 'DN-' + (list.length + 1),
      date: todayISO(),
      purchaseId,
      supplierId: b.supplierId,
      grn: b.grnNumber,
      qty,
      base,
      tax,
      total,
      reason,
    };
    this._save({
      ...d,
      purchaseReturns: [row, ...list],
      rawMaterials: d.rawMaterials.map((m) => (m === item ? { ...m, stockQty: nextQty, avgCost: nextAvg } : m)),
      suppliers: d.suppliers.map((s) => (s.id === b.supplierId ? { ...s, payableBalance: round2(s.payableBalance - total) } : s)),
    });
  }
  recordCash({ date, kind, amount, note }) {
    validateMovementDate(date, '2000-01-01');
    const rows = this.data.cashEntries || [];
    if (
      !note?.trim() ||
      ![
        'Opening cash',
        'Opening bank',
        'Cash to bank',
        'Bank to cash',
        'Capital cash',
        'Capital bank',
        'Withdrawal cash',
        'Withdrawal bank',
      ].includes(kind)
    )
      throw Error('Select transaction and enter a reference.');
    if (kind.startsWith('Opening') && rows.some((r) => r.kind === kind)) throw Error('Opening already recorded.');
    const row = {
      id: this._id(),
      date,
      kind,
      amount: checkNumber(amount, 'amount', kind.startsWith('Opening') ? 0 : 0.01),
      note: note.trim(),
    };
    this._save({ ...this.data, cashEntries: [row, ...rows] });
  }

  planCash({ date, kind, amount, note }) {
    if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date || date < todayISO())
      throw Error('Use today or a future date.');
    if (!['Collection', 'Payment'].includes(kind) || !note?.trim()) throw Error('Provide a reference for the planned movement.');
    const row = { id: this._id(), date, kind, amount: checkNumber(amount, 'amount', 0.01), note: note.trim(), open: true };
    this._save({ ...this.data, cashPlan: [row, ...(this.data.cashPlan || [])] });
  }
  closePlan(id) {
    if (!this.data.cashPlan?.some((r) => r.id === id && r.open)) throw Error('Plan already closed.');
    this._save({
      ...this.data,
      cashPlan: this.data.cashPlan.map((r) => (r.id === id ? { ...r, open: false, closedOn: todayISO() } : r)),
    });
  }
  addEmployee(emp) {
    if (emp.sourceId && !this.data.contractors.some((c) => c.id === emp.sourceId)) throw Error('Select contractor.');
    if (!emp.name?.trim()) throw Error('Enter worker name.');
    const created = {
      id: this._id(),
      name: emp.name.trim(),
      sourceId: emp.sourceId || '',
      inContract: Boolean(emp.inContract && emp.sourceId),
      phone: (emp.phone || '').trim(),
      role: emp.role || 'Factory Worker',
      department: emp.department || 'Production',
      payType: emp.payType || 'DAILY',
      basePay: Math.max(0, Number(emp.basePay || 550)),
      otRatePerHr: Math.max(0, Number(emp.otRatePerHr || 70)),
      advanceBalance: Math.max(0, Number(emp.advanceBalance || 0)),
      active: true,
    };
    this._save({ ...this.data, employees: [...this.data.employees, created] });
    return created;
  }

  markUnmarkedPresent({ empIds, date }) {
    validateMovementDate(date, '2000-01-01');
    if (!Array.isArray(empIds) || !empIds.length) throw Error('Select workers first.');
    const attendance = { ...this.data.attendance };
    let count = 0;
    for (const empId of new Set(empIds)) {
      const key = empId + '__' + date;
      if (!this.data.employees.some((e) => e.id === empId && e.active !== false)) throw Error('Check the active workforce.');
      if (attendance[key] || paidShift(this.data, empId, date)) continue;
      attendance[key] = { status: 'P', otHours: 0 };
      count++;
    }
    if (!count) throw Error('Everyone is already marked or paid.');
    this._save({ ...this.data, attendance });
    return count;
  }
  setAttendance({ empId, date, status, otHours = 0 }) {
    if (!this.data.employees.some((item) => item.id === empId) || !['P', 'A', 'HD', 'L'].includes(status)) {
      throw new Error('Choose a worker and valid attendance status.');
    }
    validateMovementDate(date, '2000-01-01');
    const hours = Number(otHours || 0);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) throw new Error('Enter overtime between 0 and 24 hours.');
    validateWorkerHours(this.data, empId, date, hours);
    const key = `${empId}__${date}`;
    if (paidShift(this.data, empId, date))
      throw Error('This day belongs to a paid period. Preserve the original slip and record a correction separately.');
    if (['A', 'L'].includes(status) && (hours > 0 || this.data.assignments?.some((a) => a.empId === empId && a.date === date)))
      throw Error('Absent or leave days cannot have overtime or assigned tasks.');
    const attendance = {
      ...this.data.attendance,
      [key]: { status, otHours: hours },
    };
    this._save({ ...this.data, attendance });
  }

  recordAdvance({ empId, amount, mode = 'Cash', date, note = '' }) {
    if (this.data.employees.find((e) => e.id === empId)?.inContract)
      throw Error('Included in contractor settlement. Do not pay twice.');
    const amt = Number(amount);
    const emp = this.data.employees.find((e) => e.id === empId);
    if (!emp || !Number.isFinite(amt) || amt <= 0) throw new Error('Choose a worker and positive advance.');
    validateMovementDate(date || todayISO(), '2000-01-01');

    const employees = this.data.employees.map((e) =>
      e.id === empId ? { ...e, advanceBalance: round2(Number(e.advanceBalance || 0) + amt) } : e
    );

    const adv = {
      id: this._id(),
      empId,
      empName: emp.name,
      date: date || todayISO(),
      amount: amt,
      mode,
      note: note.trim() || 'Worker Kharchi / Advance',
    };

    this._save({ ...this.data, employees, advances: [adv, ...this.data.advances] });
  }

  settlePayroll({ empId, periodLabel, from, to, daysWorked, otHours, grossEarned, advanceDeducted, mode = 'Cash' }) {
    if (this.data.employees.find((e) => e.id === empId)?.inContract)
      throw Error('Included in contractor settlement. Do not pay twice.');
    const emp = this.data.employees.find((e) => e.id === empId);
    const days = Number(daysWorked);
    const overtime = Number(otHours);
    const gross = Number(grossEarned);
    const deduct = Number(advanceDeducted || 0);
    if (
      !emp ||
      !String(periodLabel || '').trim() ||
      !Number.isFinite(days) ||
      days < 0 ||
      days > 31 ||
      !Number.isFinite(overtime) ||
      overtime < 0 ||
      !Number.isFinite(gross) ||
      gross < 0 ||
      !Number.isFinite(deduct) ||
      deduct < 0 ||
      deduct > gross ||
      deduct > Number(emp.advanceBalance || 0)
    ) {
      throw new Error('Enter valid payroll days, overtime, gross earnings and advance deduction.');
    }
    if (this.data.salaryPayouts.some((item) => item.empId === empId && item.periodLabel === periodLabel && !item.shifts)) {
      throw new Error('This worker has already been paid for the same period.');
    }
    const verified = checkedWages(this.data, emp, from, to);
    if (!verified.gross || verified.days !== days || verified.otHours !== overtime || verified.gross !== gross)
      throw Error('Attendance or rate changed. Reopen the payroll period.');
    const netPaid = round2(gross - deduct);

    const employees = this.data.employees.map((e) =>
      e.id === empId ? { ...e, advanceBalance: round2(Math.max(0, Number(e.advanceBalance || 0) - deduct)) } : e
    );

    const payout = {
      id: this._id(),
      empId,
      empName: emp.name,
      payType: emp.payType,
      periodLabel: from + ' – ' + to,
      from,
      to,
      shifts: verified.shifts,
      basePay: emp.basePay,
      otRate: emp.otRatePerHr,
      daysWorked: Number(daysWorked || 0),
      otHours: Number(otHours || 0),
      grossEarned: round2(gross),
      advanceDeducted: round2(deduct),
      netPaid,
      mode,
      date: todayISO(),
    };

    this._save({
      ...this.data,
      employees,
      salaryPayouts: [payout, ...this.data.salaryPayouts],
    });
    return payout;
  }

  correctPaidShift({ payoutId, date, status, otHours, reason }) {
    const slip = this.data.salaryPayouts.find((p) => p.id === payoutId);
    const original = slip?.shifts?.find((row) => row.date === date);
    const hours = Number(otHours || 0);
    if (
      !original ||
      !String(reason || '').trim() ||
      !['P', 'HD', 'A', 'L'].includes(status) ||
      !Number.isFinite(hours) ||
      hours < 0 ||
      hours > 24
    )
      throw Error('Select a paid shift and enter the correction details.');
    validateWorkerHours(this.data, slip.empId, date, hours);
    const key = slip.empId + '__' + date;
    const before = this.data.attendance[key];
    if (!before || (before.status === status && Number(before.otHours || 0) === hours))
      throw Error('The selected attendance has not changed.');
    if (
      ['A', 'L'].includes(status) &&
      (hours > 0 || this.data.assignments?.some((a) => a.empId === slip.empId && a.date === date))
    )
      throw Error('Reconcile assigned work and overtime first.');
    const after = { status, otHours: hours };
    const weighted = (day) => (day.status === 'P' ? 1 : day.status === 'HD' ? 0.5 : 0);
    const correction = {
      id: this._id(),
      date,
      before,
      after,
      reason: String(reason).trim(),
      recordedOn: todayISO(),
      estimatedDifference: round2(
        ((weighted(after) - weighted(before)) * slip.basePay) / (slip.payType === 'MONTHLY' ? 30 : 1) +
          (hours - Number(before.otHours || 0)) * slip.otRate
      ),
    };
    correction.settlementStatus = correction.estimatedDifference === 0 ? 'NO_DIFFERENCE' : 'PENDING';
    const updated = { ...slip, corrections: [...(slip.corrections || []), correction] };
    this._save({
      ...this.data,
      attendance: { ...this.data.attendance, [key]: after },
      salaryPayouts: this.data.salaryPayouts.map((p) => (p === slip ? updated : p)),
    });
  }
  settlePayrollCorrection({ payoutId, correctionId, mode = '', reference, kind }) {
    const slip = this.data.salaryPayouts.find((p) => p.id === payoutId);
    const correction = slip?.corrections?.find((row) => row.id === correctionId);
    const difference = Number(correction?.estimatedDifference || 0);
    if (!correction || !difference || correction.settlement || !String(reference || '').trim())
      throw Error('Choose an unsettled correction and enter the actual settlement reference.');
    if (kind !== 'ADJUSTED' && !(difference > 0 ? kind === 'PAID' : kind === 'RECOVERED'))
      throw Error('Select the appropriate settlement direction for this correction.');
    if (kind !== 'ADJUSTED' && !['Cash', 'Bank', 'UPI', 'Cheque'].includes(mode))
      throw Error('Choose the actual recorded settlement payment mode.');
    const settlement = {
      kind, amount: Math.abs(difference), mode: kind === 'ADJUSTED' ? '' : mode,
      date: todayISO(), reference: String(reference).trim()
    };
    const updated = { ...correction, settlementStatus: kind, settlement };
    this._save({
      ...this.data,
      salaryPayouts: this.data.salaryPayouts.map((p) => p === slip
        ? { ...p, corrections: slip.corrections.map((row) => row === correction ? updated : row) } : p)
    });
    return updated;
  }

  saveCEOAction(input) {
    const row = normalizeCEOAction(input, todayISO(), this._id());
    const previous = this.data.ceoActions || [];
    this._save({ ...this.data, ceoActions: [row, ...previous.filter((action) => action.id !== row.id)] });
    return row;
  }

  saveCEOOperations(type, input) {
    const { collection, row } = normalizeCEOOperations(type, input, this.data);
    this._save({ ...this.data, [collection]: [row, ...(this.data[collection] || []).filter((item) => item.id !== row.id)] });
    return row;
  }

  addExpense(exp) {
    const amount = Number(exp.amount);
    if (!String(exp.title || '').trim() || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('Enter an expense title and positive amount.');
    }
    validateMovementDate(exp.date || todayISO(), '2000-01-01');
    const entry = {
      id: this._id(),
      date: exp.date || todayISO(),
      category: exp.category || 'Factory Expense',
      title: exp.title.trim(),
      amount: round2(amount),
      mode: exp.mode || 'Cash',
    };
    this._save({ ...this.data, expenses: [entry, ...this.data.expenses] });
  }

  deleteExpense(id, reason) {
    if (this.data.contractJobs.some((j) => j.expenseIds?.includes(id))) throw Error('This expense is allocated to a job.');
    const expense = this.data.expenses.find((item) => item.id === id);
    if (!expense || expense.status === 'VOID') throw new Error('Choose an active expense.');
    if (!String(reason || '').trim()) throw new Error('Enter a reason to void the expense.');
    this._save({
      ...this.data,
      expenses: this.data.expenses.map((item) =>
        item.id === id ? { ...item, status: 'VOID', voidReason: reason.trim(), voidedOn: todayISO() } : item
      ),
    });
  }

  exportBackupJSON() {
    return JSON.stringify(this.data, null, 2);
  }

  importBackupJSON(rawJson) {
    this._save(validateBackupIntegrity(parseFactoryData(rawJson)), true);
  }

  resetDemoData() {
    this._save(this._clone(SEED_FACTORY_DATA), true);
  }

  startEmptyFactory() {
    const empty = this._clone(SEED_FACTORY_DATA);
    for (const [key, value] of Object.entries(empty)) {
      if (Array.isArray(value)) empty[key] = [];
    }
    empty.attendance = {};
    empty.bomRecipes = {};
    empty.settings = {
      ...empty.settings,
      factoryName: '',
      shortTag: '',
      gstin: '',
      stateCode: '',
      address: '',
      phone: '',
      email: '',
      bankName: '',
      accountNo: '',
      ifsc: '',
      invoiceTerms: '',
      gstPrefix: 'GST-',
      nonGstPrefix: 'NG-',
      quotePrefix: 'QT-',
      cnPrefix: 'CN-',
      nextGstNum: 1,
      nextNonGstNum: 1,
      nextQuoteNum: 1,
      nextCnNum: 1,
      activeRole: 'OWNER',
    };
    this._save(empty);
  }
}

export const operations = [
  'updateSettings',
  'saveBomRecipe',
  'createPurchaseOrder',
  'cancelPurchaseOrder',
  'addRawMaterial',
  'inwardRawMaterial',
  'paySupplier',
  'receiveSupplierRefund',
  'addSupplier',
  'logProductionBatch',
  'addContractor',
  'recordLotDrying',
  'recordContractPressRun',
  'issueContractJob',
  'receiveContractJob',
  'approveContractJob',
  'payContractor',
  'recordContractorAdjustment',
  'allocateContractorAdjustment',
  'addInquiry',
  'updateInquiryStatus',
  'classifyRejectedGoods',
  'completeRework',
  'addFinishedProduct',
  'adjustFinishedStock',
  'updateFinishedRate',
  'addParty',
  'receivePartyPayment',
  'collectBillDue',
  'createQuotation',
  'convertQuotationToBill',
  'createSalesOrderFromQuote',
  'cancelSalesOrder',
  'convertSalesOrderToBill',
  'createBill',
  'createShipment',
  'confirmDelivery',
  'cancelShipment',
  'createCreditNoteReturn',
  'payCustomerRefund',
  'voidBill',
  'addEmployee',
  'markUnmarkedPresent',
  'setAttendance',
  'recordAdvance',
  'settlePayroll',
  'correctPaidShift',
  'settlePayrollCorrection',
  'saveCEOAction',
  'saveCEOOperations',
  'addExpense',
  'deleteExpense',
  'importBackupJSON',
  'startEmptyFactory',
  'assignWorker',
  'createChallan',
  'cancelChallan',
  'returnPurchase',
  'recordCash',
  'planCash',
  'closePlan',
  'resolveCustody',
  'saveWorkRate',
];
const instance = new FactoryStore(null, { emptyOnInit: typeof window !== 'undefined' });
export const factoryStore = new Proxy(instance, {
  get(store, key) {
    const method = store[key];
    if (typeof method !== 'function') return method;
    if (!operations.includes(key)) return method.bind(store);
    return (...args) => {
      if (typeof window === 'undefined') return method.apply(store, args);
      if (!store.remoteSync) throw new FactoryStorageError('Sign in and reconnect before saving.');
      store.command = { id: crypto.randomUUID(), name: key, args: JSON.parse(JSON.stringify(args)) };
      store.serial = 0;
      try {
        return method.apply(store, args);
      } finally {
        store.command = null;
      }
    };
  },
});
