import { SEED_FACTORY_DATA } from '../data/seedFactoryData.js';
import { round2, todayISO } from '../utils/plywoodMath.js';
import { orderStatus, purchaseValue } from '../utils/purchasing.js';

const STORAGE_KEY = 'plyforge_factory_erp_v1';

export class FactoryStorageError extends Error {}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isRecordList = (value) => Array.isArray(value) && value.every(isRecord);

function parseFactoryData(raw) {
  const parsed = JSON.parse(raw);
  if (!isRecord(parsed) || !isRecord(parsed.settings)) {
    throw new Error('The file is missing PlyForge factory settings.');
  }
  // These collections were introduced after the original factory file format.
  const data = {
    purchaseOrders: [], supplierPayments: [],
    contractors: [], contractJobs: [], contractorPayments: [],
    suppliers: [], purchaseBills: [], bomRecipes: {}, quotations: [], creditNotes: [], partyPayments: [],
    ...parsed,
    settings: { ...SEED_FACTORY_DATA.settings, ...parsed.settings },
  };
  for (const [key, example] of Object.entries(SEED_FACTORY_DATA)) {
    if (Array.isArray(example) && !isRecordList(data[key])) {
      throw new Error(`Invalid PlyForge records in "${key}".`);
    }
  }
  for (const key of ['attendance', 'bomRecipes']) {
    if (!isRecord(data[key]) || !Object.values(data[key]).every(isRecord)) {
      throw new Error(`Invalid PlyForge records in "${key}".`);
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
  constructor(getStorage = typeof window === 'undefined' ? null : () => window.localStorage) {
    this.getStorage = getStorage;
    this.listeners = new Set();
    this.lastStored = undefined;
    this.recovery = null;
    this.data = null;
    this._load();
  }

  _clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  _load() {
    if (!this.getStorage) {
      this.data = this._clone(SEED_FACTORY_DATA);
      return;
    }
    try {
      this.lastStored = this.getStorage().getItem(STORAGE_KEY);
    } catch {
      this.recovery = 'PlyForge could not read this browser’s storage. Allow site storage, then retry.';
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
      this._save(this._clone(SEED_FACTORY_DATA));
    } catch (error) {
      this.recovery = error.message;
    }
  }

  _save(nextData, recover = false) {
    if (this.recovery && !(recover && typeof this.lastStored === 'string')) {
      throw new FactoryStorageError(this.recovery);
    }
    if (this.getStorage) {
      try {
        const storage = this.getStorage();
        if (storage.getItem(STORAGE_KEY) !== this.lastStored) {
          throw new FactoryStorageError('The saved records changed in another window. Reload PlyForge before retrying.');
        }
        const raw = JSON.stringify(nextData);
        storage.setItem(STORAGE_KEY, raw);
        this.lastStored = raw;
      } catch (error) {
        if (error instanceof FactoryStorageError) throw error;
        throw new FactoryStorageError('PlyForge could not save this change. Check available browser storage and site permissions, then retry.');
      }
    }
    this.data = nextData;
    this.recovery = null;
    this.listeners.forEach((fn) => fn(this.data));
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getState() {
    return this.data;
  }

  updateSettings(patch) {
    this._save({
      ...this.data,
      settings: { ...this.data.settings, ...patch },
    });
  }

  // ── Production BOM Formulas ──
  saveBomRecipe(productId, recipe) {
    this._save({
      ...this.data,
      bomRecipes: {
        ...(this.data.bomRecipes || {}),
        [productId]: {
          corePerSheet: Math.max(0, Number(recipe.corePerSheet || 0)),
          facePerSheet: Math.max(0, Number(recipe.facePerSheet || 0)),
          glueKgPerSheet: Math.max(0, Number(recipe.glueKgPerSheet || 0)),
          overheadPerSheet: Math.max(0, Number(recipe.overheadPerSheet || 0)),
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
        rawId: raw.id, rawName: raw.name, unit: raw.unit,
        qty: purchaseValue(item.qty, 'quantity', 0.01),
        rate: purchaseValue(item.rate, 'rate'), receivedQty: 0,
      };
    });
    const orders = this.data.purchaseOrders || [];
    const number = orders.reduce((n, order) => Math.max(n, order.sequence || 0), 0) + 1;
    const order = {
      id: crypto.randomUUID(), sequence: number, orderNumber: `PO-${number}`, date: date || todayISO(),
      supplierId, supplierName: supplier.name, items: lines,
    };
    this._save({ ...this.data, purchaseOrders: [order, ...orders] });
    return order;
  }

  cancelPurchaseOrder(id) {
    const order = this.data.purchaseOrders.find((entry) => entry.id === id);
    if (!order || ['Received', 'Closed'].includes(orderStatus(order))) throw new Error('This order has no open quantity.');
    this._save({
      ...this.data,
      purchaseOrders: this.data.purchaseOrders.map((entry) => entry.id === id ? { ...entry, closedOn: todayISO() } : entry),
    });
  }

  addRawMaterial(item) {
    const next = {
      ...this.data,
      rawMaterials: [
        {
          id: `rm_${Date.now()}`,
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

  inwardRawMaterial({ id, addQty, unitCost, freight = 0, paidNow = 0, creditAmount = 0, vehicleNo = '', date, purchaseOrderId, expectedReceived }) {
    const qty = purchaseValue(addQty, 'received quantity', 0.01);
    const cost = purchaseValue(unitCost, 'unit cost');
    const fr = purchaseValue(freight, 'freight');
    const paid = purchaseValue(paidNow, 'payment');
    const matchedRaw = this.data.rawMaterials.find((rm) => rm.id === id);
    if (!matchedRaw) throw new Error('Choose an existing raw material.');
    const order = (this.data.purchaseOrders || []).find((o) => o.id === purchaseOrderId);
    const line = order?.items.find((item) => item.rawId === id);
    if (purchaseOrderId && (!line || order.closedOn || qty > round2(line.qty - line.receivedQty))) {
      throw new Error('Receipt exceeds the open purchase order quantity.');
    }
    if (line && expectedReceived !== line.receivedQty) throw new Error('Receipt quantity has changed. Reopen this order line.');

    const rawMaterials = this.data.rawMaterials.map((rm) => {
      if (rm.id !== id) return rm;
      const oldQty = Number(rm.stockQty || 0);
      const oldVal = oldQty * Number(rm.avgCost || 0);
      const newTotalQty = round2(oldQty + qty);
      const nextAvg = round2((oldVal + qty * cost) / newTotalQty);
      return { ...rm, stockQty: newTotalQty, avgCost: nextAvg };
    });

    const totalAmt = round2(qty * cost + fr);
    const unpaid = creditAmount > 0 ? purchaseValue(creditAmount, 'credit') : round2(totalAmt - paid);
    if (unpaid < 0 || unpaid > totalAmt) throw new Error('The payment or credit exceeds the receipt total.');
    const supObj = this.data.suppliers.find((s) => order ? s.id === order.supplierId : s.name === matchedRaw.supplier);
    if (!supObj && unpaid > 0) throw new Error('Register this supplier or receive against a purchase order before recording credit.');

    const suppliers = (this.data.suppliers || []).map((s) =>
      unpaid > 0 && s.id === supObj?.id
        ? { ...s, payableBalance: round2(Number(s.payableBalance || 0) + unpaid) }
        : s
    );

    const nextGrnNum = 501 + (this.data.purchaseBills?.length || 0);
    const purchaseRecord = {
      id: crypto.randomUUID(),
      grnNumber: `GRN-${nextGrnNum}`,
      purchaseOrderId: order?.id || '', orderNumber: order?.orderNumber || '',
      date: date || todayISO(),
      supplierId: supObj?.id || '',
      supplierName: supObj?.name || matchedRaw.supplier || 'Local Supplier',
      rawId: id,
      rawName: matchedRaw?.name || 'Raw Material',
      qty,
      unit: matchedRaw?.unit || 'Kg',
      rate: cost,
      freight: fr,
      totalAmt,
      paidAmt: round2(Math.max(0, totalAmt - unpaid)),
      creditAmt: unpaid,
      vehicleNo: (vehicleNo || '').trim().toUpperCase(),
    };

    this._save({
      ...this.data,
      rawMaterials,
      suppliers,
      purchaseOrders: order ? this.data.purchaseOrders.map((entry) => entry.id !== order.id ? entry : {
        ...order, items: order.items.map((item) => item !== line ? item : { ...item, receivedQty: round2(item.receivedQty + qty) }),
      }) : this.data.purchaseOrders,
      purchaseBills: [purchaseRecord, ...(this.data.purchaseBills || [])],
    });
    return purchaseRecord;
  }

  paySupplier({ supplierId, amount }) {
    const amt = purchaseValue(amount, 'payment', 0.01);
    const supplier = this.data.suppliers.find((s) => s.id === supplierId);
    if (!supplier || amt > Number(supplier.payableBalance)) throw new Error('The payment exceeds the supplier balance.');
    const suppliers = (this.data.suppliers || []).map((s) =>
      s.id === supplierId ? { ...s, payableBalance: Math.max(0, round2(Number(s.payableBalance || 0) - amt)) } : s
    );
    const payment = { id: crypto.randomUUID(), supplierId, supplierName: supplier.name, amount: amt, date: todayISO() };
    this._save({ ...this.data, suppliers, supplierPayments: [payment, ...(this.data.supplierPayments || [])] });
  }

  addSupplier(sup) {
    if (!/^\d{10}$/.test(String(sup.phone || '').replace(/\D/g, ''))) {
      throw new Error('Supplier mobile number must contain 10 digits.');
    }
    const created = {
      id: `sup_${Date.now()}`,
      name: sup.name.trim(),
      phone: (sup.phone || '').trim(),
      city: (sup.city || '').trim(),
      category: sup.category || 'Timber Logs',
      payableBalance: Math.max(0, Number(sup.payableBalance || 0)),
    };
    this._save({ ...this.data, suppliers: [created, ...(this.data.suppliers || [])] });
  }

  // ── Production Batches ──
  logProductionBatch(batch) {
    const aGrade = Number(batch.aGradeSheets ?? 0);
    const bGrade = Number(batch.bGradeSheets ?? 0);
    const scrap = Number(batch.scrapSheets ?? 0);
    if (![aGrade, bGrade, scrap].every((qty) => Number.isSafeInteger(qty) && qty >= 0)) {
      throw new Error('Enter whole, non-negative sheet counts.');
    }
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
    let rawCost = 0;
    const rawMaterials = this.data.rawMaterials.map((rm) => {
      const deduct = usage.get(rm.id);
      if (!deduct) return rm;
      const available = Number(rm.stockQty || 0);
      if (!Number.isFinite(available) || deduct > available) {
        throw new Error(`${rm.name} needs ${deduct} ${rm.unit}. Available stock is ${available} ${rm.unit}.`);
      }
      rawCost += deduct * Number(rm.avgCost || 0);
      return { ...rm, stockQty: round2(available - deduct) };
    });

    const totalBatchCost = round2(rawCost + otherCost);
    const usableSheets = Math.max(1, aGrade + bGrade);
    const costPerSheet = Math.round(totalBatchCost / usableSheets);

    let targetProdName = batch.productName || 'Plywood Batch';
    const finishedProducts = this.data.finishedProducts.map((fp) => {
      let next = fp;
      if (fp.id === batch.productId) {
        targetProdName = `${fp.name} • ${fp.thickness} (${fp.sizeId.replace('x', '×')})`;
        const nextCostSqFt = fp.sqftPerSheet > 0 ? round2(costPerSheet / fp.sqftPerSheet) : fp.prodCostPerSqFt;
        next = {
          ...next,
          sheetStock: Number(next.sheetStock || 0) + aGrade,
          prodCostPerSqFt: costPerSheet > 0 ? nextCostSqFt : next.prodCostPerSqFt,
        };
      }
      if (routeBGrade && fp.id === batch.bGradeProductId) {
        next = { ...next, sheetStock: Number(next.sheetStock || 0) + bGrade };
      }
      return next;
    });

    const newBatch = {
      id: `pb-${Date.now()}`,
      batchNo: `PR-${String(this.data.productionBatches.length + 101)}`,
      date: batch.date || todayISO(),
      shift: batch.shift || 'Day Shift (Press #1)',
      productId: batch.productId,
      productName: targetProdName,
      aGradeSheets: aGrade,
      bGradeSheets: bGrade,
      scrapSheets: scrap,
      coreUsed,
      faceUsed,
      glueUsedKg,
      otherCost,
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
    const mobile = String(phone || '').replace(/\D/g, '');
    if (!name?.trim() || mobile.length !== 10) throw new Error('Enter the contractor name and a 10-digit mobile number.');
    const rate = Number(ratePerSheet);
    if (!Number.isFinite(rate) || rate < 0) throw new Error('Enter a valid rate per accepted sheet.');
    const contractor = { id: crypto.randomUUID(), name: name.trim(), phone: mobile, ratePerSheet: rate, balance: 0 };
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
    });
  }

  issueContractJob({ contractorId, materials, date, note = '' }) {
    const contractor = (this.data.contractors || []).find((item) => item.id === contractorId);
    if (!contractor) throw new Error('Select a contractor.');
    if (!Array.isArray(materials) || !materials.length) throw new Error('Add raw material to issue.');
    const quantities = new Map();
    for (const line of materials) {
      const material = this.data.rawMaterials.find((item) => item.id === line.rawId);
      const qty = Number(line.qty);
      if (!material || !Number.isFinite(qty) || qty <= 0 || qty !== round2(qty)) {
        throw new Error('Enter a valid raw material and quantity.');
      }
      quantities.set(material.id, round2((quantities.get(material.id) || 0) + qty));
    }
    const issued = [...quantities].map(([rawId, qty]) => {
      const material = this.data.rawMaterials.find((item) => item.id === rawId);
      if (qty > Number(material.stockQty || 0)) throw new Error(`${material.name} has insufficient stock.`);
      return { rawId, name: material.name, unit: material.unit, qty, unitCost: Number(material.avgCost || 0) };
    });
    const rawMaterials = this.data.rawMaterials.map((item) => ({
      ...item, stockQty: round2(Number(item.stockQty || 0) - (quantities.get(item.id) || 0)),
    }));
    const job = {
      id: crypto.randomUUID(), number: `JOB-${(this.data.contractJobs || []).length + 1}`,
      contractorId, contractorName: contractor.name, date: date || todayISO(),
      note: note.trim(), status: 'ISSUED', materials: issued, outputs: [],
      rawReturns: [], rawWaste: [], charge: 0, paidAmount: 0,
    };
    this._save({ ...this.data, rawMaterials, contractJobs: [job, ...(this.data.contractJobs || [])] });
    return job;
  }

  receiveContractJob({ jobId, outputs, rawReturns = [], rawWaste = [] }) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    if (!job || job.status !== 'ISSUED') throw new Error('Select an issued job.');
    if (!Array.isArray(outputs) || !outputs.length) throw new Error('Enter finished goods by product and size.');
    const countedOutputs = outputs.map((line) => {
      const product = this.data.finishedProducts.find((item) => item.id === line.productId);
      const goodQty = Number(line.goodQty || 0);
      const rejectedQty = Number(line.rejectedQty || 0);
      if (!product || !Number.isSafeInteger(goodQty) || !Number.isSafeInteger(rejectedQty) ||
          goodQty < 0 || rejectedQty < 0 || goodQty + rejectedQty === 0) {
        throw new Error('Enter valid accepted and rejected sheet counts for each size.');
      }
      return { productId: product.id, name: product.name, sizeId: product.sizeId, goodQty, rejectedQty };
    });
    const returned = new Map();
    const wasted = new Map();
    for (const [entries, bucket] of [[rawReturns, returned], [rawWaste, wasted]]) {
      for (const line of entries) {
        const qty = Number(line.qty || 0);
        if (!job.materials.some((item) => item.rawId === line.rawId) ||
            !Number.isFinite(qty) || qty < 0 || qty !== round2(qty)) {
          throw new Error('Enter valid returned and wasted material quantities.');
        }
        bucket.set(line.rawId, round2((bucket.get(line.rawId) || 0) + qty));
      }
    }
    const accounting = job.materials.map((item) => {
      const returnQty = returned.get(item.rawId) || 0;
      const wasteQty = wasted.get(item.rawId) || 0;
      if (returnQty + wasteQty > item.qty) throw new Error(`${item.name} returns and waste exceed the issued quantity.`);
      return { rawId: item.rawId, returnedQty: returnQty, wasteQty, usedQty: round2(item.qty - returnQty - wasteQty) };
    });
    const rawMaterials = this.data.rawMaterials.map((item) => ({
      ...item, stockQty: round2(Number(item.stockQty || 0) + (returned.get(item.id) || 0)),
    }));
    const totalGood = countedOutputs.reduce((sum, item) => sum + item.goodQty, 0);
    const contractor = this.data.contractors.find((item) => item.id === job.contractorId);
    const charge = round2(totalGood * Number(contractor.ratePerSheet || 0));
    const updated = {
      ...job, outputs: countedOutputs, rawReturns: accounting,
      charge, status: 'RECEIVED', receivedOn: todayISO(),
    };
    this._save({
      ...this.data, rawMaterials,
      contractJobs: this.data.contractJobs.map((item) => item.id === jobId ? updated : item),
    });
    return updated;
  }

  approveContractJob(jobId) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    if (!job || job.status !== 'RECEIVED') throw new Error('Select a received job for approval.');
    const additions = new Map();
    for (const output of job.outputs) {
      additions.set(output.productId, (additions.get(output.productId) || 0) + output.goodQty);
    }
    const rawCost = job.materials.reduce((sum, item) => {
      const returned = job.rawReturns.find((line) => line.rawId === item.rawId);
      return sum + Number(item.unitCost || 0) *
        (Number(returned?.usedQty || 0) + Number(returned?.wasteQty || 0));
    }, 0);
    const totalGood = job.outputs.reduce((sum, item) => sum + item.goodQty, 0);
    const unitCost = totalGood ? (rawCost + job.charge) / totalGood : 0;
    const finishedProducts = this.data.finishedProducts.map((item) => {
      const added = additions.get(item.id) || 0;
      if (!added) return item;
      const oldQty = Number(item.sheetStock || 0);
      const sqft = Number(item.sqftPerSheet || 32);
      const oldCost = oldQty * sqft * Number(item.prodCostPerSqFt || 0);
      return {
        ...item, sheetStock: oldQty + added,
        prodCostPerSqFt: round2((oldCost + added * unitCost) / ((oldQty + added) * sqft)),
      };
    });
    const contractors = this.data.contractors.map((item) => item.id === job.contractorId
      ? { ...item, balance: round2(Number(item.balance || 0) + job.charge) } : item);
    const updated = { ...job, status: 'APPROVED', approvedOn: todayISO(), rawCost: round2(rawCost) };
    this._save({
      ...this.data, finishedProducts, contractors,
      contractJobs: this.data.contractJobs.map((item) => item.id === jobId ? updated : item),
    });
    return updated;
  }

  payContractor({ jobId, amount, mode = 'Bank' }) {
    const job = (this.data.contractJobs || []).find((item) => item.id === jobId);
    const paid = Number(amount);
    if (!job || !['APPROVED', 'SETTLED'].includes(job.status) ||
        !Number.isFinite(paid) || paid <= 0 || paid > round2(job.charge - job.paidAmount)) {
      throw new Error('Payment exceeds the approved job balance.');
    }
    const nextPaid = round2(job.paidAmount + paid);
    const updated = { ...job, paidAmount: nextPaid, status: nextPaid === job.charge ? 'SETTLED' : 'APPROVED' };
    const payment = { id: crypto.randomUUID(), jobId, contractorId: job.contractorId, amount: paid, mode, date: todayISO() };
    this._save({
      ...this.data,
      contractors: this.data.contractors.map((item) => item.id === job.contractorId
        ? { ...item, balance: round2(item.balance - paid) } : item),
      contractJobs: this.data.contractJobs.map((item) => item.id === jobId ? updated : item),
      contractorPayments: [payment, ...(this.data.contractorPayments || [])],
    });
    return payment;
  }

  // ── Finished Goods Stock ──
  addFinishedProduct(item) {
    const newItem = {
      id: `fp_${Date.now()}`,
      name: item.name.trim(),
      grade: item.grade || 'MR-COM',
      thickness: item.thickness || '18mm',
      sizeId: item.sizeId || '8x4',
      sqftPerSheet: Number(item.sqftPerSheet || 32),
      sheetStock: Math.max(0, Number(item.sheetStock || 0)),
      minStock: Math.max(0, Number(item.minStock || 50)),
      ratePerSqFt: Math.max(0, Number(item.ratePerSqFt || 0)),
      prodCostPerSqFt: Math.max(0, Number(item.prodCostPerSqFt || 0)),
      godown: item.godown || 'Shed A • Rack 1',
    };
    this._save({
      ...this.data,
      finishedProducts: [newItem, ...this.data.finishedProducts],
    });
  }

  adjustFinishedStock(productId, deltaSheets) {
    const finishedProducts = this.data.finishedProducts.map((fp) => {
      if (fp.id !== productId) return fp;
      return { ...fp, sheetStock: Math.max(0, Number(fp.sheetStock || 0) + Number(deltaSheets || 0)) };
    });
    this._save({ ...this.data, finishedProducts });
  }

  updateFinishedRate(productId, ratePerSqFt) {
    const finishedProducts = this.data.finishedProducts.map((fp) =>
      fp.id === productId ? { ...fp, ratePerSqFt: Math.max(0, Number(ratePerSqFt || 0)) } : fp
    );
    this._save({ ...this.data, finishedProducts });
  }

  // ── Parties, Payments, Quotations, Dual Bills & Credit Note Returns ──
  addParty(party) {
    if (!/^\d{10}$/.test(String(party.phone || '').replace(/\D/g, ''))) {
      throw new Error('Customer mobile number must contain 10 digits.');
    }
    const created = {
      id: `pt_${Date.now()}`,
      name: party.name.trim(),
      phone: (party.phone || '').trim(),
      city: (party.city || '').trim(),
      gstin: (party.gstin || '').trim().toUpperCase(),
      creditLimit: Math.max(0, Number(party.creditLimit || 200000)),
      balance: Math.max(0, Number(party.balance || 0)),
    };
    this._save({ ...this.data, parties: [created, ...this.data.parties] });
    return created;
  }

  receivePartyPayment({ partyId, amount, mode = 'Cash / UPI', note = '' }) {
    const amt = Math.max(0, Number(amount || 0));
    if (amt <= 0) return;
    const party = this.data.parties.find((p) => p.id === partyId);
    const parties = this.data.parties.map((p) =>
      p.id === partyId ? { ...p, balance: Math.max(0, round2(Number(p.balance || 0) - amt)) } : p
    );
    const payRec = {
      id: `pp_${Date.now()}`,
      partyId,
      partyName: party?.name || 'Dealer',
      date: todayISO(),
      amount: amt,
      mode,
      note: note.trim() || 'Ledger Receipt',
    };
    this._save({
      ...this.data,
      parties,
      partyPayments: [payRec, ...(this.data.partyPayments || [])],
    });
  }

  collectBillDue({ billId, amount, mode = 'Cash / UPI' }) {
    const target = this.data.bills.find((b) => b.id === billId);
    if (!target || target.status === 'VOID') return;
    const due = Math.max(0, round2(Number(target.grandTotal || 0) - Number(target.paidAmount || 0)));
    const pay = Math.min(due, Math.max(0, Number(amount || 0)));
    if (pay <= 0) return;

    const bills = this.data.bills.map((b) => {
      if (b.id !== billId) return b;
      const nextPaid = round2(Number(b.paidAmount || 0) + pay);
      return {
        ...b,
        paidAmount: nextPaid,
        status: nextPaid >= Number(b.grandTotal || 0) ? 'PAID' : 'PARTIAL',
      };
    });

    const parties = this.data.parties.map((p) =>
      p.id === target.partyId ? { ...p, balance: Math.max(0, round2(Number(p.balance || 0) - pay)) } : p
    );

    const payRec = {
      id: `pp_${Date.now()}`,
      partyId: target.partyId,
      partyName: target.partyName,
      date: todayISO(),
      amount: pay,
      mode,
      note: `Against ${target.billNumber}`,
    };

    this._save({
      ...this.data,
      bills,
      parties,
      partyPayments: [payRec, ...(this.data.partyPayments || [])],
    });
  }

  createQuotation(quoteInput) {
    const settings = { ...this.data.settings };
    const seq = settings.nextQuoteNum || 301;
    const billNumber = `${settings.quotePrefix || 'QT-26-'}${seq}`;
    settings.nextQuoteNum = Number(seq) + 1;

    const newQuote = {
      ...quoteInput,
      id: `qt-${Date.now()}`,
      billType: 'QUOTE',
      billNumber,
      paidAmount: 0,
      status: 'OPEN',
    };

    this._save({
      ...this.data,
      settings,
      quotations: [newQuote, ...(this.data.quotations || [])],
    });
    return newQuote;
  }

  convertQuotationToBill(quoteId, targetType = 'GST') {
    const q = (this.data.quotations || []).find((x) => x.id === quoteId);
    if (!q || q.status === 'CONVERTED') return null;

    // Recalculate totals strictly for GST vs NON_GST
    const isGst = targetType === 'GST';
    const taxBase = round2(Number(q.subTaxable || 0) + Number(q.loadingCharges || 0) + Number(q.freightCharges || 0));
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    const gstRate = isGst ? Number(q.gstRate || this.data.settings.defaultGstRate || 18) : 0;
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

  createBill(billInput) {
    if (!['GST', 'NON_GST'].includes(billInput.billType)) {
      throw new Error('Select GST invoice or challan.');
    }
    if (!Array.isArray(billInput.items) || billInput.items.length === 0) {
      throw new Error('Add at least one product to the bill.');
    }
    const sourceQuote = billInput.sourceQuoteId
      ? (this.data.quotations || []).find((quote) => quote.id === billInput.sourceQuoteId)
      : null;
    if (billInput.sourceQuoteId && (!sourceQuote || sourceQuote.status === 'CONVERTED')) {
      throw new Error('This quotation is no longer available for conversion.');
    }

    const qtyByProd = {};
    for (const item of billInput.items) {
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

    const isGst = billInput.billType === 'GST';
    const settings = { ...this.data.settings };
    const seq = isGst ? settings.nextGstNum : settings.nextNonGstNum;
    const prefix = isGst ? settings.gstPrefix : settings.nonGstPrefix;
    const billNumber = `${prefix}${seq}`;

    if (isGst) settings.nextGstNum = Number(seq) + 1;
    else settings.nextNonGstNum = Number(seq) + 1;

    const finishedProducts = this.data.finishedProducts.map((fp) =>
      qtyByProd[fp.id]
        ? { ...fp, sheetStock: Number(fp.sheetStock || 0) - qtyByProd[fp.id] }
        : fp
    );

    const grandTotal = Number(billInput.grandTotal || 0);
    const paidAmount = Math.min(grandTotal, Math.max(0, Number(billInput.paidAmount || 0)));
    const dueAdded = round2(Math.max(0, grandTotal - paidAmount));
    const status = paidAmount >= grandTotal ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

    const parties = this.data.parties.map((p) =>
      p.id === billInput.partyId && dueAdded > 0
        ? { ...p, balance: round2(Number(p.balance || 0) + dueAdded) }
        : p
    );

    const newBill = {
      ...billInput,
      id: `b-${Date.now()}`,
      billNumber,
      paidAmount,
      status,
    };

    const nextPayments =
      paidAmount > 0
        ? [
            {
              id: `pp_${Date.now()}`,
              partyId: billInput.partyId,
              partyName: billInput.partyName,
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
            quote.id === sourceQuote.id
              ? { ...quote, status: 'CONVERTED', convertedBillNo: billNumber }
              : quote
          )
        : this.data.quotations,
      partyPayments: nextPayments,
    });
    return newBill;
  }

  createCreditNoteReturn({ origBillId, returnQtyByProduct, reason = 'Damaged / Wrong Size Return' }) {
    const bill = this.data.bills.find((b) => b.id === origBillId);
    if (!bill || bill.status === 'VOID') return null;

    const remainingByProduct = {};
    for (const item of bill.items || []) {
      remainingByProduct[item.productId] = (remainingByProduct[item.productId] || 0) + Number(item.qty || 0);
    }
    for (const note of this.data.creditNotes || []) {
      if (note.origBillNumber !== bill.billNumber) continue;
      for (const item of note.items || []) {
        remainingByProduct[item.productId] = (remainingByProduct[item.productId] || 0) - Number(item.qty || 0);
      }
    }
    for (const [productId, value] of Object.entries(returnQtyByProduct)) {
      const requested = Number(value || 0);
      if (!Number.isSafeInteger(requested) || requested < 0 || requested > (remainingByProduct[productId] || 0)) {
        throw new Error('Return quantity exceeds the sheets still eligible on this invoice.');
      }
    }

    const requestedByProduct = { ...returnQtyByProduct };
    const returnItems = [];
    let subTaxable = 0;

    (bill.items || []).forEach((it) => {
      const rq = Math.min(Number(it.qty || 0), Number(requestedByProduct[it.productId] || 0));
      if (rq > 0) {
        requestedByProduct[it.productId] -= rq;
        const sq = round2(rq * Number(it.sqftPerSheet || 32));
        const unitDiscFactor = 1 - Number(it.discountPct || 0) / 100;
        const lineTaxable = round2(sq * Number(it.ratePerSqFt || 0) * unitDiscFactor);
        subTaxable = round2(subTaxable + lineTaxable);
        returnItems.push({
          ...it,
          qty: rq,
          totalSqFt: sq,
          taxable: lineTaxable,
        });
      }
    });

    if (returnItems.length === 0) return null;

    const isGst = bill.billType === 'GST';
    const totalTaxAmt = isGst ? round2((subTaxable * Number(bill.gstRate || 18)) / 100) : 0;
    const cgst = isGst && bill.taxMode !== 'INTER' ? round2(totalTaxAmt / 2) : 0;
    const sgst = isGst && bill.taxMode !== 'INTER' ? round2(totalTaxAmt - cgst) : 0;
    const igst = isGst && bill.taxMode === 'INTER' ? totalTaxAmt : 0;
    const creditTotal = Math.round(subTaxable + totalTaxAmt);

    // Restore returned sheets to Godown
    const restoreMap = {};
    returnItems.forEach((it) => {
      restoreMap[it.productId] = (restoreMap[it.productId] || 0) + it.qty;
    });
    const finishedProducts = this.data.finishedProducts.map((fp) =>
      restoreMap[fp.id] ? { ...fp, sheetStock: Number(fp.sheetStock || 0) + restoreMap[fp.id] } : fp
    );

    // Adjust Party Udhaar Credit
    const parties = this.data.parties.map((p) =>
      p.id === bill.partyId ? { ...p, balance: Math.max(0, round2(Number(p.balance || 0) - creditTotal)) } : p
    );

    const settings = { ...this.data.settings };
    const seq = settings.nextCnNum || 401;
    const cnNumber = `${settings.cnPrefix || 'CN-26-'}${seq}`;
    settings.nextCnNum = Number(seq) + 1;

    const cn = {
      id: `cn-${Date.now()}`,
      billNumber: cnNumber,
      billType: 'CREDIT_NOTE',
      origBillNumber: bill.billNumber,
      origBillType: bill.billType,
      date: todayISO(),
      partyId: bill.partyId,
      partyName: bill.partyName,
      partyCity: bill.partyCity,
      partyGstin: bill.partyGstin,
      taxMode: bill.taxMode,
      gstRate: bill.gstRate,
      hsnCode: bill.hsnCode,
      reason,
      items: returnItems,
      subTaxable,
      cgst,
      sgst,
      igst,
      totalTaxAmt,
      grandTotal: creditTotal,
      paidAmount: creditTotal,
      status: 'CREDITED',
    };

    this._save({
      ...this.data,
      settings,
      finishedProducts,
      parties,
      creditNotes: [cn, ...(this.data.creditNotes || [])],
    });
    return cn;
  }

  voidBill(billId) {
    const target = this.data.bills.find((b) => b.id === billId);
    if (!target || target.status === 'VOID') return;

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

    const finishedProducts = this.data.finishedProducts.map((fp) =>
      restoreByProd[fp.id] ? { ...fp, sheetStock: Number(fp.sheetStock || 0) + restoreByProd[fp.id] } : fp
    );

    const credited = (this.data.creditNotes || [])
      .filter((note) => note.origBillNumber === target.billNumber)
      .reduce((total, note) => total + Number(note.grandTotal || 0), 0);
    const unpaid = round2(Math.max(0, Number(target.grandTotal || 0) - Number(target.paidAmount || 0) - credited));
    const parties = this.data.parties.map((p) =>
      p.id === target.partyId && unpaid > 0
        ? { ...p, balance: Math.max(0, round2(Number(p.balance || 0) - unpaid)) }
        : p
    );

    const bills = this.data.bills.map((b) => (b.id === billId ? { ...b, status: 'VOID' } : b));
    this._save({ ...this.data, finishedProducts, parties, bills });
  }

  // ── Employees, Daily Haziri, Advance Kharchi & Payroll ──
  addEmployee(emp) {
    const created = {
      id: `emp_${Date.now()}`,
      name: emp.name.trim(),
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

  setAttendance({ empId, date, status, otHours = 0 }) {
    const key = `${empId}__${date}`;
    const attendance = {
      ...this.data.attendance,
      [key]: { status, otHours: Math.max(0, Number(otHours || 0)) },
    };
    this._save({ ...this.data, attendance });
  }

  recordAdvance({ empId, amount, mode = 'Cash', date, note = '' }) {
    const amt = Math.max(0, Number(amount || 0));
    if (amt <= 0) return;
    const emp = this.data.employees.find((e) => e.id === empId);
    if (!emp) return;

    const employees = this.data.employees.map((e) =>
      e.id === empId ? { ...e, advanceBalance: round2(Number(e.advanceBalance || 0) + amt) } : e
    );

    const adv = {
      id: `adv_${Date.now()}`,
      empId,
      empName: emp.name,
      date: date || todayISO(),
      amount: amt,
      mode,
      note: note.trim() || 'Worker Kharchi / Advance',
    };

    this._save({ ...this.data, employees, advances: [adv, ...this.data.advances] });
  }

  settlePayroll({ empId, periodLabel, daysWorked, otHours, grossEarned, advanceDeducted, mode = 'Cash' }) {
    const emp = this.data.employees.find((e) => e.id === empId);
    if (!emp) return null;
    const deduct = Math.min(Number(emp.advanceBalance || 0), Math.max(0, Number(advanceDeducted || 0)));
    const gross = Math.max(0, Number(grossEarned || 0));
    const netPaid = round2(Math.max(0, gross - deduct));

    const employees = this.data.employees.map((e) =>
      e.id === empId ? { ...e, advanceBalance: round2(Math.max(0, Number(e.advanceBalance || 0) - deduct)) } : e
    );

    const payout = {
      id: `pay_${Date.now()}`,
      empId,
      empName: emp.name,
      payType: emp.payType,
      periodLabel,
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

  addExpense(exp) {
    const entry = {
      id: `exp_${Date.now()}`,
      date: exp.date || todayISO(),
      category: exp.category || 'Factory Expense',
      title: exp.title.trim(),
      amount: Math.max(0, Number(exp.amount || 0)),
      mode: exp.mode || 'Cash',
    };
    this._save({ ...this.data, expenses: [entry, ...this.data.expenses] });
  }

  deleteExpense(id) {
    this._save({ ...this.data, expenses: this.data.expenses.filter((e) => e.id !== id) });
  }

  exportBackupJSON() {
    return JSON.stringify(this.data, null, 2);
  }

  importBackupJSON(rawJson) {
    this._save(parseFactoryData(rawJson), true);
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
      nonGstPrefix: 'CH-',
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

export const factoryStore = new FactoryStore();
