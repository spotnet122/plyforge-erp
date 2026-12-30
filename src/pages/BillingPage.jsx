import { ArrowRight, ArrowLeftRight } from 'lucide-react';
import { dispatchLines } from '../utils/dispatch.js';
import { Mode } from '../components/Operations.jsx';
import { RegisterPagination, useRegisterPagination } from '../components/RegisterPagination.jsx';
import { dueFor } from '../utils/finance.js';
import { commercialPrintDocument } from '../utils/handover.js';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Receipt,
  Plus,
  Trash2,
  Printer,
  Ban,
  Users,
  Truck,
  CheckCircle2,
  Wallet,
  ShieldCheck,
  FileSpreadsheet,
  Search,
  Send,
  RotateCcw,
  BookOpen,
  ClipboardList,
  ArrowRightCircle,
} from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import PriceComparison from '../components/PriceComparison';
import { analyzeDealerComparison } from '../utils/ceoIntelligence';
import { whatsappLink } from '../utils/sharing';
import { calcItemTotals, calcBillTotals, fmtINR, todayISO } from '../utils/plywoodMath';
import { DataCard, DataTable, StatusBadge } from '../components/ErpUI.jsx';
import { blankDocumentDraft, findInquirySku, inquiryReference } from '../utils/inquiryDraft.js';
import { missingInvoiceIssuerFields } from '../utils/invoicePrint.js';

export default function BillingPage({ data, theme, activeRole = 'OWNER', initialBillType = 'GST', initialSubTab, onNavigationChange, onPreviewBill, onPreviewPassbook, showToast, extraDeliveryContent = null }) {
  const isOwner = activeRole === 'OWNER';
  const [localSubTab, setLocalSubTab] = useState(initialSubTab === 'more' ? 'delivery' : initialSubTab || 'new');
  const [localBillType, setLocalBillType] = useState(initialBillType);
  const subTab = onNavigationChange ? initialSubTab || 'new' : localSubTab;
  const billType = onNavigationChange ? initialBillType : localBillType;
  const setSubTab = view => onNavigationChange ? onNavigationChange({view}) : setLocalSubTab(view);
  const setBillType = mode => onNavigationChange ? onNavigationChange({mode}) : setLocalBillType(mode);
  const openQuote = () => {
    if (onNavigationChange) onNavigationChange({view: 'new', mode: 'QUOTE'});
    else { setLocalBillType('QUOTE'); setLocalSubTab('new'); }
  };
  const [registerFilter, setRegisterFilter] = useState('ALL');
  const [billSearch, setBillSearch] = useState('');

  // Builder State
  const [date, setDate] = useState(todayISO());
  const [partyId, setPartyId] = useState(data.parties[0]?.id || '');
  const [taxMode, setTaxMode] = useState('INTRA');
  const [gstRate, setGstRate] = useState(String(data.settings.defaultGstRate ?? 18));
  const [vehicleNo, setVehicleNo] = useState('');
  const [lrNumber, setLrNumber] = useState('');
  const [ewayBill, setEwayBill] = useState('');
  const [loadingCharges, setLoadingCharges] = useState('0');
  const [freightCharges, setFreightCharges] = useState('0');
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Credit');
  const [freeGoodsReason, setFreeGoodsReason] = useState('');
  const [sourceInquiryId, setSourceInquiryId] = useState('');
  const [inquiryReviewed, setInquiryReviewed] = useState(false);

  // Item Adder
  const [selectedProdId, setSelectedProdId] = useState(data.finishedProducts[0]?.id || '');
  const [draftSheets, setDraftSheets] = useState('');
  const [draftRate, setDraftRate] = useState(String(data.finishedProducts[0]?.ratePerSqFt ?? 0));
  const [draftDisc, setDraftDisc] = useState('0');
  const [items, setItems] = useState([]);
  const [lineError, setLineError] = useState('');
  const quoteNumbers = useMemo(() => new Map((data.quotations || []).map((q) => [q.id, q.billNumber])), [data.quotations]);

  const resetDocument = (product = data.finishedProducts[0] || null) => {
    const blank = blankDocumentDraft({ date: todayISO(), defaultGstRate: data.settings.defaultGstRate, product });
    setDate(blank.date);
    setTaxMode(blank.taxMode);
    setGstRate(blank.gstRate);
    setItems(blank.items);
    setVehicleNo(blank.vehicleNo);
    setLrNumber(blank.lrNumber);
    setEwayBill(blank.ewayBill);
    setPaidAmount(blank.paidAmount);
    setPaymentMode(blank.paymentMode);
    setLoadingCharges(blank.loadingCharges);
    setFreightCharges(blank.freightCharges);
    setDraftSheets(blank.draftSheets);
    setDraftDisc(blank.draftDisc);
    setSelectedProdId(blank.selectedProdId);
    setDraftRate(blank.draftRate);
    setFreeGoodsReason(blank.freeGoodsReason);
    setSourceInquiryId('');
    setInquiryReviewed(false);
    setLineError('');
  };
  const sourceInquiry = (data.inquiries || []).find((inq) => inq.id === sourceInquiryId);
  const hasDocumentDraft = () => Boolean(
    sourceInquiryId || items.length || draftSheets || vehicleNo || lrNumber || ewayBill || paidAmount ||
    Number(loadingCharges) || Number(freightCharges) || Number(draftDisc) || freeGoodsReason ||
    date !== todayISO() || taxMode !== 'INTRA' || Number(gstRate) !== Number(data.settings.defaultGstRate ?? 18) ||
    draftRate !== String(data.finishedProducts.find((item) => item.id === selectedProdId)?.ratePerSqFt ?? '')
  );
  const confirmFreshDraft = () => !hasDocumentDraft() ||
    window.confirm('Start a new document? The current unsaved draft will be cleared. Cancel to keep working on it.');
  const changeCustomer = (id) => {
    if (id === partyId) return;
    if (!confirmFreshDraft()) return;
    resetDocument();
    setPartyId(id);
  };
  const changeDocumentType = (type) => {
    if (sourceInquiryId && type !== 'QUOTE') {
      if (!confirmFreshDraft()) return;
      resetDocument();
    }
    setBillType(type);
  };
  const confirmInvoiceProfile = (type) => {
    if (type !== 'GST' && type !== 'NON_GST') return true;
    const missing = missingInvoiceIssuerFields(data.settings, type === 'GST');
    return !missing.length || window.confirm(
      'Factory profile is incomplete: ' + missing.join(', ') +
      '. Complete these details in Settings → GST & Profile before issuing this document. Continue saving anyway?'
    );
  };
  useEffect(() => {
    if (sourceInquiryId && billType !== 'QUOTE') resetDocument();
  }, [billType, sourceInquiryId]);
  useEffect(() => setInquiryReviewed(false), [sourceInquiryId, items]);
  useEffect(() => setLineError(''), [selectedProdId, draftSheets, draftRate, draftDisc, billType, items]);

  // Modals
  const [showAddParty, setShowAddParty] = useState(false);
  const [newParty, setNewParty] = useState({ name: '', phone: '', city: '', gstin: '', creditLimit: '300000', creditDays: '30' });
  const [partyError, setPartyError] = useState('');
  const [payModalParty, setPayModalParty] = useState(null);
  const [payAmt, setPayAmt] = useState('');
  const [billDueModal, setBillDueModal] = useState(null);
  const [paymentChannel, setChannel] = useState('Cash');
  const [billDueAmt, setBillDueAmt] = useState('');
  const [returnModalBill, setReturnModalBill] = useState(null);
  const [includeCharges, setIncludeCharges] = useState(false);
  const [returnQtyMap, setReturnQtyMap] = useState({});
  const [returnReason, setReturnReason] = useState('Damaged corner / Size exchange');

  const selectedSku = data.finishedProducts.find((p) => p.id === selectedProdId);
  const selectedParty = data.parties.find((p) => p.id === partyId);

  useEffect(() => {
    if ((!partyId || !data.parties.some((p) => p.id === partyId)) && data.parties.length > 0) {
      setPartyId(data.parties[0].id);
    }
  }, [data.parties, partyId]);

  useEffect(() => {
    if (!sourceInquiryId && (!selectedProdId || !data.finishedProducts.some((p) => p.id === selectedProdId)) && data.finishedProducts.length > 0) {
      setSelectedProdId(data.finishedProducts[0].id);
      setDraftRate(String(data.finishedProducts[0].ratePerSqFt || 0));
    }
  }, [data.finishedProducts, selectedProdId, sourceInquiryId]);

  const handleSelectSku = (id) => {
    setSelectedProdId(id);
    const fp = data.finishedProducts.find((p) => p.id === id);
    setDraftRate(fp ? String(fp.ratePerSqFt ?? '') : '');
  };

  const draftPreview = useMemo(() => {
    if (!selectedSku) return null;
    return calcItemTotals({
      sheets: draftSheets,
      sqftPerSheet: selectedSku.sqftPerSheet,
      ratePerSqFt: draftRate,
      discountPct: draftDisc,
    });
  }, [selectedSku, draftSheets, draftRate, draftDisc]);

  const handleAddLineItem = () => {
    if (!selectedSku || !draftPreview) return setLineError('Choose a product first. If the list is empty, add a product in Godown Stock.');
    if (!Number.isSafeInteger(draftPreview.qty) || draftPreview.qty < 1) return setLineError('Enter the number of pieces as a whole number.');
    if (!draftRate.trim() || !Number.isFinite(Number(draftRate)) || Number(draftRate) < 0) return setLineError('Enter a valid rate.');
    if (Number(draftDisc) < 0 || Number(draftDisc) > 100) return setLineError('Enter a discount from 0 to 100%.');
    const added = items.filter((i) => i.productId === selectedSku.id).reduce((sum, item) => sum + item.qty, 0);
    const stock = Number(selectedSku.sheetStock || 0);
    // A quote is a price proposal. Physical stock is checked when it becomes a bill.
    if (billType !== 'QUOTE' && added + draftPreview.qty > stock) {
      return setLineError(`Only ${stock} in stock. ${added} already on this bill. You can add ${Math.max(0, stock - added)} more.`);
    }
    setLineError('');
    setItems((prev) => [
      ...prev,
      {
        productId: selectedSku.id,
        name: `${selectedSku.name} • ${selectedSku.thickness}`,
        sizeId: selectedSku.sizeId,
        sqftPerSheet: selectedSku.sqftPerSheet,
        qty: draftPreview.qty,
        totalSqFt: draftPreview.totalSqFt,
        ratePerSqFt: Number(draftRate || 0),
        discountPct: Number(draftDisc || 0),
        taxable: draftPreview.taxable,
      },
    ]);
    // Do not leave a previously added inquiry quantity in the product adder.
    if (sourceInquiryId) { setDraftSheets(''); setDraftDisc('0'); }
  };

  const billTotals = useMemo(
    () =>
      calcBillTotals({
        items,
        billType: billType === 'NON_GST' ? 'NON_GST' : 'GST',
        gstRate: Number(gstRate),
        taxMode,
        loadingCharges: Number(loadingCharges || 0),
        freightCharges: Number(freightCharges || 0),
      }),
    [items, billType, gstRate, taxMode, loadingCharges, freightCharges]
  );

  const handleCreateDocument = (e) => {
    e.preventDefault();
    if (!selectedParty) {
      showToast('Select or add a customer with a 10-digit mobile number first.');
      setShowAddParty(true);
      return;
    }
    if (items.length === 0) {
      showToast('Add at least one product first.');
      return;
    }

    if (sourceInquiryId) {
      if (!sourceInquiry || billType !== 'QUOTE') {
        showToast('Start a fresh quotation from the inquiry inbox.', true);
        return;
      }
      if (draftSheets.trim()) {
        showToast('Add the pending product or clear its quantity before saving.', true);
        return;
      }
      if (!inquiryReviewed) {
        showToast('Confirm the inquiry products, dimensions and quantities first.', true);
        return;
      }
    }
    if (items.some((item) => Number(item.taxable) === 0) && !freeGoodsReason.trim()) {
      showToast('Enter a reason for items valued at zero.', true);
      return;
    }
    if (!confirmInvoiceProfile(billType)) return;

    const basePayload = {
      date,
      ...(sourceInquiryId ? { sourceInquiryId } : {}),
      freeGoodsReason: items.some((item) => Number(item.taxable) === 0) ? freeGoodsReason.trim() : '',
      partyId: selectedParty.id,
      partyName: selectedParty.name,
      partyCity: selectedParty.city || '',
      partyGstin: selectedParty.gstin || '',
      taxMode,
      gstRate: billType === 'NON_GST' ? 0 : Number(gstRate),
      hsnCode: data.settings.hsnCode,
      vehicleNo: vehicleNo.trim().toUpperCase(),
      lrNumber: lrNumber.trim(),
      ewayBill: billType === 'GST' ? ewayBill.trim() : '',
      loadingCharges: Number(loadingCharges || 0),
      freightCharges: Number(freightCharges || 0),
      items,
      subTaxable: billTotals.subTaxable,
      cgst: billTotals.cgst,
      sgst: billTotals.sgst,
      igst: billTotals.igst,
      totalTaxAmt: billTotals.totalTaxAmt,
      roundOff: billTotals.roundOff,
      grandTotal: billTotals.grandTotal,
    };

    try {
      if (billType === 'QUOTE') {
        const q = factoryStore.createQuotation(basePayload);
        resetDocument();
        showToast(`Quotation ${q.billNumber} saved!`);
        onPreviewBill(q);
        return;
      }

      const created = factoryStore.createBill({
        ...basePayload,
        billType,
        paidAmount: paymentMode === 'Credit' ? 0 : paidAmount === '' ? billTotals.grandTotal : Number(paidAmount),
        paymentMode,
      });
      resetDocument();
      showToast(`${billType === 'GST' ? 'GST Invoice' : 'Non-GST Bill'} ${created.billNumber} saved!`);
      onPreviewBill(created);
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleCreateParty = (e) => {
    e.preventDefault();
    if (!confirmFreshDraft()) return;
    try {
      const p = factoryStore.addParty(newParty);
      resetDocument();
      setPartyId(p.id);
      setPartyError('');
      setShowAddParty(false);
      setNewParty({ name: '', phone: '', city: '', gstin: '', creditLimit: '300000', creditDays: '30' });
      showToast(`Dealer "${p.name}" added.`);
    } catch (error) {
      setPartyError(error.message);
    }
  };

  const handleReceivePayment = (e) => {
    e.preventDefault();
    if (!payModalParty || Number(payAmt) <= 0) return;
    try {
      factoryStore.receivePartyPayment({ partyId: payModalParty.id, mode: paymentChannel, amount: Number(payAmt) });
      showToast(`Received ${fmtINR(payAmt)} from ${payModalParty.name}`);
      setPayModalParty(null);
      setPayAmt('');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleCollectBillDue = (e) => {
    e.preventDefault();
    if (!billDueModal || Number(billDueAmt) <= 0) return;
    try {
      factoryStore.collectBillDue({ billId: billDueModal.id, mode: paymentChannel, amount: Number(billDueAmt) });
      showToast(`Collected ${fmtINR(billDueAmt)} on ${billDueModal.billNumber}`);
      setBillDueModal(null);
      setBillDueAmt('');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleConfirmReturn = (e) => {
    e.preventDefault();
    if (!returnModalBill) return;
    try {
      const cn = factoryStore.createCreditNoteReturn({
        origBillId: returnModalBill.id,
        includeCharges,
        returnQtyByProduct: returnQtyMap,
        reason: returnReason,
      });
      if (!cn) {
        showToast('Enter at least 1 sheet to return.');
        return;
      }
      showToast(`Credit Note ${cn.billNumber} issued & stock restored!`);
      setReturnModalBill(null);
      setReturnQtyMap({});
      onPreviewBill(cn);
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const sendWhatsAppDispatch = (bill) => {
    const due = dueFor(data, bill);
    const sheets = (bill.items || []).reduce((a, it) => a + Number(it.qty || 0), 0);
    const msg = `*${data.settings.factoryName}*\nDoc: *${bill.billNumber}*\nParty: ${bill.partyName}\nTotal Qty: *${sheets} Sheets*\nVehicle: ${bill.vehicleNo || 'Self'} | LR: ${bill.lrNumber || '-'}\nTotal: *${fmtINR(bill.grandTotal)}*`;
    const party = data.parties.find((item) => item.id === bill.partyId);
    try {
      window.open(whatsappLink(party?.phone, msg + (bill.billType === 'QUOTE' ? '' : `\nBalance Due: *${fmtINR(due)}*`)), '_blank', 'noopener,noreferrer');
    } catch (error) {
      showToast(error.message, true);
    }
  };

  const filteredBills = useMemo(() => data.bills.filter((b) => {
    if (registerFilter !== 'ALL' && b.billType !== registerFilter) return false;
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    return b.billNumber.toLowerCase().includes(q) || b.partyName.toLowerCase().includes(q) || (b.vehicleNo || '').toLowerCase().includes(q);
  }), [data.bills, registerFilter, billSearch]);
  const billsPage = useRegisterPagination(filteredBills, registerFilter + '\0' + billSearch);
  const [partySearch,setPartySearch] = useState('');
  const filteredParties = useMemo(()=>{const q=partySearch.trim().toLowerCase();return !q?data.parties:data.parties.filter(p=>[p.name,p.city,p.phone,p.gstin].join(' ').toLowerCase().includes(q));},[data.parties,partySearch]);
  const partyPage = useRegisterPagination(filteredParties,partySearch);

  const selectedBuyer = data.parties.find((p) => p.id === partyId);
  const estimatedCost = items.reduce((a, x) => a + Number(data.finishedProducts.find((p) => p.id === x.productId)?.prodCostPerSqFt || 0) * x.totalSqFt, 0);
  const isGst = billType === 'GST';
  const isQuote = billType === 'QUOTE';

  return (
    <div className="space-y-3.5 animate-enter">
      {/* Header + Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`p-2 rounded-xl shrink-0 ${isGst ? 'bg-indigo-100 text-indigo-700' : isQuote ? 'bg-teal-100 text-teal-700' : 'bg-amber-100 text-amber-800'}`}
          >
            <Receipt className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-black truncate ${theme.textMain}`}>Sales &amp; Bills</h2>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-indigo-950/10 border border-indigo-500/20 overflow-x-auto scrollbar-none shrink-0">
          {[
            { id: 'new', label: '+ New Bill', active: subTab === 'new' },
            { id: 'register', label: `Bills (${data.bills.length})`, active: subTab === 'register' },
            { id: 'khata', label: `Party Due (${data.parties.length})`, active: subTab === 'khata' },
            {
              id: 'delivery',
              label: `More${(data.inquiries || []).filter((i) => i.status === 'NEW').length ? ` (${(data.inquiries || []).filter((i) => i.status === 'NEW').length})` : ''}`,
              active: ['delivery', 'quotes', 'inquiries'].includes(subTab),
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition ${
                t.active ? 'bg-indigo-600 text-white shadow' : `${theme.textSoft} hover:bg-indigo-500/10`
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {['delivery', 'quotes', 'inquiries'].includes(subTab) && (
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-stone-950/5 border border-stone-300/60 w-fit">
          {[
            { id: 'delivery', label: 'Delivery Slip' },
            { id: 'quotes', label: `Quotes & Returns (${(data.quotations?.length || 0) + (data.creditNotes?.length || 0)})` },
            { id: 'inquiries', label: `Inquiries (${(data.inquiries || []).filter((i) => i.status === 'NEW').length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition ${
                subTab === t.id ? 'bg-teal-600 text-white shadow' : `${theme.textSoft} hover:bg-teal-500/10`
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {subTab === 'delivery' && (
        <div className="space-y-4">
          {extraDeliveryContent}
        </div>
      )}

      {/* TAB 1: BUILDER (GST | NON-GST | QUOTATION) */}
      {subTab === 'new' && selectedBuyer && (
        <aside className={'p-3 rounded-xl text-xs font-semibold ' + theme.subtleBg}>
          {selectedBuyer.name} · Current due {fmtINR(selectedBuyer.balance)} · Credit limit {fmtINR(selectedBuyer.creditLimit)}
          {estimatedCost > billTotals.subTaxable && (
            <strong className="block text-rose-600">
              Below recorded cost by {fmtINR(estimatedCost - billTotals.subTaxable)}. Check unit price and discount.
            </strong>
          )}
        </aside>
      )}
      {subTab === 'new' && (
        <form onSubmit={handleCreateDocument} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 space-y-3.5 min-w-0">
            <div
              className={`${theme.cardBg} rounded-2xl p-4 space-y-3 border-t-4 ${isGst ? 'border-t-indigo-600' : isQuote ? 'border-t-teal-600' : 'border-t-amber-500'}`}
            >
              {sourceInquiry && (
                <div className="rounded-xl border border-teal-200/80 bg-teal-50 p-2.5 text-xs text-teal-900 space-y-1">
                  <strong>Inquiry {inquiryReference(sourceInquiry)} · {sourceInquiry.name}</strong>
                  <p>{sourceInquiry.product} · {sourceInquiry.size || sourceInquiry.grade || 'Size to confirm'} · {sourceInquiry.qty || 'Quantity to confirm'} pieces</p>
                  {sourceInquiry.note && <p>{sourceInquiry.note}</p>}
                  <p className="text-[11px]">Review the actual product, dimensions and quantity before adding it to the quotation.</p>
                  <button type="button" className="font-bold underline" onClick={() => { if (confirmFreshDraft()) resetDocument(); }}>
                    Clear inquiry draft
                  </button>
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-3">
                <label className="text-xs font-bold">
                  1. Document{' '}
                  <select
                    className={theme.inputBg + ' p-2 rounded'}
                    value={isQuote ? 'QUOTE' : 'INVOICE'}
                    onChange={(e) => changeDocumentType(e.target.value === 'QUOTE' ? 'QUOTE' : 'GST')}
                  >
                    <option value="INVOICE">Invoice</option>
                    <option value="QUOTE">Quote</option>
                  </select>
                </label>
                {!isQuote && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>GST applicable?</span>
                    <div className="grid grid-cols-2 gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => changeDocumentType('GST')}
                        className={`px-2.5 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-black flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                          isGst ? 'bg-indigo-600 text-white shadow' : `${theme.subtleBg} ${theme.textSoft}`
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Yes · GST
                      </button>
                      <button
                        type="button"
                        onClick={() => changeDocumentType('NON_GST')}
                        className={`px-2.5 py-1.5 rounded-xl text-[10px] sm:text-[11px] font-black flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                          billType === 'NON_GST' ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950 shadow' : `${theme.subtleBg} ${theme.textSoft}`
                        }`}
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" /> No · Non-GST
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div className="sm:col-span-8">
                  <div className="flex justify-between items-center mb-1">
                    <label className={`text-[10px] font-bold ${theme.textSoft}`}>Dealer / Party</label>
                    <button
                      type="button"
                      onClick={() => setShowAddParty(true)}
                      className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      + Add Party
                    </button>
                  </div>
                  <select
                    aria-label="Customer"
                    value={partyId}
                    onChange={(e) => changeCustomer(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-xl font-bold ${theme.inputBg}`}
                  >
                    {data.parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.city}) — Bal: {fmtINR(p.balance)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Date</label>
                  <input
                    aria-label="Date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-xl ${theme.inputBg}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Vehicle No.</label>
                  <input
                    aria-label="Vehicle No."
                    type="text"
                    placeholder="UP-32-XX"
                    value={vehicleNo}
                    onChange={(e) => setVehicleNo(e.target.value)}
                    className={`w-full px-2.5 py-1.5 rounded-lg font-mono uppercase ${theme.inputBg}`}
                  />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>LR / Bilty No.</label>
                  <input
                    aria-label="LR / Bilty No."
                    type="text"
                    placeholder="LR-1024"
                    value={lrNumber}
                    onChange={(e) => setLrNumber(e.target.value)}
                    className={`w-full px-2.5 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                  />
                </div>
                {billType !== 'NON_GST' ? (
                  <>
                    <div>
                      <label className="block text-[10px] font-bold mb-1 text-indigo-600">Tax Mode</label>
                      <select
                        aria-label="Tax Mode"
                        value={taxMode}
                        onChange={(e) => setTaxMode(e.target.value)}
                        className={`w-full px-2 py-1.5 rounded-lg font-bold ${theme.inputBg}`}
                      >
                        <option value="INTRA">CGST + SGST</option>
                        <option value="INTER">IGST</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold mb-1 text-indigo-600">E-Way Ref</label>
                      <input
                        aria-label="E-Way Ref"
                        type="text"
                        placeholder={isQuote ? 'Not reqd' : 'Optional'}
                        value={ewayBill}
                        onChange={(e) => setEwayBill(e.target.value)}
                        className={`w-full px-2.5 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                      />
                    </div>
                  </>
                ) : (
                  <div className="col-span-2 flex items-end">
                    <div className="w-full px-2.5 py-1.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[10px] truncate">
                      Non-GST bill · Use only where applicable. All sales remain in the ledger.
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 2-Row Item Adder */}
            <div className={`${theme.cardBg} rounded-2xl p-4 space-y-3`}>
              <span className={`text-xs font-black uppercase tracking-wider block ${theme.textMain}`}>2. Add products (Auto Sheet <ArrowLeftRight aria-hidden="true" className="inline-block size-3 align-middle" /> Sq.Ft)</span>
              <div className="space-y-2 text-xs">
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-8 sm:col-span-9">
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Select product</label>
                    <select
                      aria-label="Select product"
                      value={selectedProdId}
                      onChange={(e) => handleSelectSku(e.target.value)}
                      className={`w-full px-2.5 py-2 rounded-xl font-bold ${theme.inputBg}`}
                    >
                      <option value="">Choose a product</option>
                      {data.finishedProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {[p.skuCode, p.name, p.design, p.finish].filter(Boolean).join(' · ')} ({p.thickness} • {p.sizeId.replace('x', '×')}) — {p.sheetStock}{' '}
                          Sh
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Pieces</label>
                    <input
                      aria-label="Sheets"
                      type="number"
                      min="1"
                      value={draftSheets}
                      onChange={(e) => setDraftSheets(e.target.value)}
                      className={`w-full px-2.5 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-4">
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Rate / Sq.Ft ₹</label>
                    <input
                      aria-label="Rate / Sq.Ft ₹"
                      type="number"
                      min="0"
                      step="any"
                      value={draftRate}
                      onChange={(e) => setDraftRate(e.target.value)}
                      className={`w-full px-2.5 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
                    />
                  </div>
                  <div className="col-span-3">
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Disc %</label>
                    <input
                      aria-label="Disc %"
                      type="number"
                      min="0"
                      max="100"
                      value={draftDisc}
                      onChange={(e) => setDraftDisc(e.target.value)}
                      className={`w-full px-2.5 py-2 rounded-xl font-mono ${theme.inputBg}`}
                    />
                  </div>
                  <div className="col-span-5">
                    <button
                      type="button"
                      onClick={handleAddLineItem}
                      className={`w-full py-2 px-3 rounded-xl text-xs font-black flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                        isGst ? 'bg-indigo-600 text-white' : isQuote ? 'bg-teal-600 text-white' : 'bg-amber-400 text-zinc-950'
                      }`}
                    >
                      <Plus className="w-4 h-4" /> Add Item
                    </button>
                  </div>
                </div>

                {lineError && (
                  <p role="alert" className="rounded-lg bg-rose-100 p-2 text-xs font-semibold text-rose-800">
                    {lineError}
                  </p>
                )}
                <PriceComparison
                  kind="Sale"
                  unit="Sq.Ft"
                  value={draftRate}
                  effectiveValue={Number(draftRate || 0) * (1 - Number(draftDisc || 0) / 100)}
                  dealerIntel={analyzeDealerComparison({
                    bills: data.bills,
                    creditNotes: data.creditNotes,
                    parties: data.parties,
                    product: selectedSku,
                    partyId,
                    draftRate,
                    draftDisc,
                    draftQty: draftSheets,
                    settings: data.settings,
                  })}
                  entries={data.bills
                    .filter((bill) => bill.status !== 'VOID')
                    .flatMap((bill) =>
                      (bill.items || [])
                        .filter((item) => item.productId === selectedProdId)
                        .map((item) => ({
                          id: bill.id,
                          reference: bill.billNumber,
                          date: bill.date,
                          party: bill.partyName,
                          qty: item.qty,
                          rate: item.ratePerSqFt,
                          effectiveRate: Number(item.ratePerSqFt || 0) * (1 - Number(item.discountPct || 0) / 100),
                        }))
                    )}
                />
              </div>

              {draftPreview && selectedSku && (
                <div className={`${theme.subtleBg} px-3 py-1.5 rounded-xl text-[11px] flex items-center justify-between gap-2`}>
                  <span className="truncate">
                    Area:{' '}
                    <strong className="font-mono">
                      {draftPreview.qty} × {selectedSku.sqftPerSheet} = {draftPreview.totalSqFt} Sq.Ft
                    </strong>
                  </span>
                  <span className="font-mono font-black text-indigo-600 shrink-0">{fmtINR(draftPreview.taxable)}</span>
                </div>
              )}

              {items.length > 0 && (
                <div className="overflow-x-auto border border-stone-200 rounded-xl">
                  <table className="w-full min-w-[460px] text-left text-xs">
                    <thead className={theme.tableHead}>
                      <tr>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-2 py-2 text-right">Sh</th>
                        <th className="px-2 py-2 text-right">Sq.Ft</th>
                        <th className="px-2 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Taxable ₹</th>
                        <th className="px-2 py-2"></th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${theme.divideCls}`}>
                      {items.map((it, idx) => (
                        <tr key={idx}>
                          <td className={`px-3 py-2 font-bold ${theme.textMain}`}>
                            {it.name} ({it.sizeId.replace('x', '×')})
                          </td>
                          <td className="px-2 py-2 text-right font-mono">{it.qty}</td>
                          <td className="px-2 py-2 text-right font-mono">{it.totalSqFt}</td>
                          <td className="px-2 py-2 text-right font-mono">₹{it.ratePerSqFt}</td>
                          <td className="px-3 py-2 text-right font-mono font-black">{fmtINR(it.taxable)}</td>
                          <td className="px-2 py-2 text-right">
                            <button
                              aria-label="Remove"
                              type="button"
                              onClick={() => setItems(items.filter((_, i) => i !== idx))}
                              className="text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {sourceInquiry && items.length > 0 && (
                <label className="flex items-start gap-2 rounded-lg border border-teal-200 bg-teal-50 p-2.5 text-xs font-semibold text-teal-900">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={inquiryReviewed} onChange={(e) => setInquiryReviewed(e.target.checked)} />
                  I have checked the products, dimensions and quantities against this inquiry.
                </label>
              )}
            </div>
          </div>

          {/* Right Summary */}
          <div
            className={`lg:col-span-4 ${theme.cardBg} rounded-2xl p-4 space-y-3 lg:sticky lg:top-4 border-t-4 ${isGst ? 'border-t-indigo-600' : isQuote ? 'border-t-teal-600' : 'border-t-amber-500'}`}
          >
            <h3 className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>
              3. {isQuote ? 'Quotation Estimate' : isGst ? 'GST Summary' : 'Non-GST Bill Summary'}
            </h3>

            {items.some((item) => Number(item.taxable) === 0) && (
              <label className="block text-xs font-bold">
                Reason for free goods / zero-value item
                <input aria-label="Reason for free goods" value={freeGoodsReason} required onChange={(e) => setFreeGoodsReason(e.target.value)}
                  className={theme.inputBg + ' mt-1 w-full rounded-lg px-2.5 py-2'} placeholder="e.g. Sample supplied without charge" />
              </label>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Loading ₹</label>
                <input
                  aria-label="Loading ₹"
                  type="number"
                  min="0"
                  value={loadingCharges}
                  onChange={(e) => setLoadingCharges(e.target.value)}
                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                />
              </div>
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Freight ₹</label>
                <input
                  aria-label="Freight ₹"
                  type="number"
                  min="0"
                  value={freightCharges}
                  onChange={(e) => setFreightCharges(e.target.value)}
                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono ${theme.inputBg}`}
                />
              </div>
            </div>

            {billType !== 'NON_GST' && (
              <div className="text-xs">
                <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>GST Slab</label>
                <select
                  aria-label="GST Slab"
                  value={gstRate}
                  onChange={(e) => setGstRate(e.target.value)}
                  className={`w-full px-2.5 py-1.5 rounded-lg font-mono font-bold ${theme.inputBg}`}
                >
                  <option value="18">18% GST</option>
                  {![12, 18, 28].includes(Number(gstRate)) && <option value={gstRate}>{gstRate}% · configured rate</option>}
                  <option value="12">12% GST</option>
                  <option value="28">28% GST</option>
                </select>
              </div>
            )}

            <div className={`${theme.subtleBg} rounded-xl p-3 space-y-1 text-xs`}>
              <div className="flex justify-between">
                <span className={theme.textSoft}>Volume</span>
                <strong className="font-mono">
                  {billTotals.totalSheets} Sh ({billTotals.totalSqFt} sf)
                </strong>
              </div>
              <div className="flex justify-between">
                <span className={theme.textSoft}>Goods Value</span>
                <strong className="font-mono">{fmtINR(billTotals.subTaxable)}</strong>
              </div>
              <div className="flex justify-between">
                <span className={theme.textSoft}>Loading/Freight</span>
                <strong className="font-mono">{fmtINR(billTotals.extraCharges)}</strong>
              </div>
              {billType !== 'NON_GST' && taxMode !== 'INTER' && (
                <>
                  <div className="flex justify-between text-indigo-600 font-semibold">
                    <span>CGST ({Number(gstRate) / 2}%)</span>
                    <span className="font-mono">{fmtINR(billTotals.cgst)}</span>
                  </div>
                  <div className="flex justify-between text-indigo-600 font-semibold">
                    <span>SGST ({Number(gstRate) / 2}%)</span>
                    <span className="font-mono">{fmtINR(billTotals.sgst)}</span>
                  </div>
                </>
              )}
              {billType !== 'NON_GST' && taxMode === 'INTER' && (
                <div className="flex justify-between text-indigo-600 font-semibold">
                  <span>IGST ({gstRate}%)</span>
                  <span className="font-mono">{fmtINR(billTotals.igst)}</span>
                </div>
              )}
              <div className="flex justify-between items-center border-t border-stone-300/70 pt-2 text-sm font-black">
                <span>Grand Total</span>
                <span className="font-mono text-base text-emerald-600">{fmtINR(billTotals.grandTotal)}</span>
              </div>
            </div>

            {!isQuote && (
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Paid Now ₹</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={paymentMode === 'Credit'}
                    aria-label="Paid now"
                    placeholder={paymentMode === 'Credit' ? 'No receipt' : 'Blank = full payment'}
                    value={paymentMode === 'Credit' ? '0' : paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className={`w-full px-2.5 py-1.5 rounded-lg font-mono font-bold ${theme.inputBg}`}
                  />
                </div>
                <div>
                  <label className={`block text-[10px] font-bold mb-1 ${theme.textSoft}`}>Mode</label>
                  <select
                    aria-label="Receipt mode"
                    value={paymentMode}
                    onChange={(e) => {
                      setPaymentMode(e.target.value);
                      setPaidAmount('');
                    }}
                    className={`w-full px-2 py-1.5 rounded-lg ${theme.inputBg}`}
                  >
                    <option>RTGS / NEFT</option>
                    <option>Cash</option>
                    <option>UPI</option>
                    <option>Cheque</option>
                    <option>Credit</option>
                  </select>
                </div>
              </div>
            )}

            <button
              type="submit"
              className={`w-full py-3 rounded-xl text-xs font-black uppercase tracking-wider shadow-md cursor-pointer flex items-center justify-center gap-1.5 ${
                isGst
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                  : isQuote
                    ? 'bg-teal-600 hover:bg-teal-500 text-white'
                    : 'bg-gradient-to-r from-amber-400 to-orange-500 text-zinc-950'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {isQuote ? 'Save & Print Quotation' : `Save & Print ${isGst ? 'GST Bill' : 'Non-GST Bill'}`}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: BILL REGISTER (+ RETURN / CREDIT NOTE + PAY DUE) */}
      {subTab === 'register' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5 shrink-0">
              {[
                { id: 'ALL', label: 'All' },
                { id: 'GST', label: 'GST' },
                { id: 'NON_GST', label: 'Non-GST Bill' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRegisterFilter(f.id)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ${registerFilter === f.id ? 'bg-indigo-600 text-white' : `${theme.cardBg} ${theme.textSoft}`}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 max-w-xs min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-indigo-500 absolute left-3 top-2.5" />
              <input
                aria-label="Search bill no, party, vehicle..."
                type="text"
                placeholder="Search bill no, party, vehicle..."
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
                className={`w-full pl-8 pr-3 py-1.5 rounded-xl text-xs ${theme.inputBg}`}
              />
            </div>
          </div>

          <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className={theme.tableHead}>
                  <tr>
                    <th className="px-3 py-2.5">Bill</th>
                    <th className="px-3 py-2.5">Party &amp; Vehicle</th>
                    <th className="px-3 py-2.5 text-right">Volume</th>
                    <th className="px-3 py-2.5 text-right">Amount / Due</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${theme.divideCls}`}>
                  {billsPage.rows.map((b) => {
                    const sheets = (b.items || []).reduce((a, it) => a + Number(it.qty || 0), 0);
                    const sqft = (b.items || []).reduce((a, it) => a + Number(it.totalSqFt || 0), 0);
                    const due = dueFor(data, b);
                    return (
                      <tr key={b.id} className={`${theme.tableRowHover} ${b.status === 'VOID' ? 'opacity-50' : ''}`}>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[9px] font-black ${b.billType === 'GST' ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-900'}`}
                          >
                            {b.billType === 'GST' ? 'GST TAX' : 'NON-GST'}
                          </span>
                          <div className={`font-mono font-black mt-0.5 ${theme.textMain}`}>{b.billNumber}</div>
                          <div className={`text-[10px] ${theme.textMuted}`}>{b.date}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className={`font-bold ${theme.textMain}`}>{b.partyName}</div>
                          <div className={`text-[10px] flex items-center gap-1 ${theme.textMuted}`}>
                            <Truck className="w-3 h-3" /> {b.vehicleNo || 'Self'} • {b.lrNumber || 'Direct'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                          <div className={`font-bold ${theme.textMain}`}>{sheets} Sh</div>
                          <div className={`text-[10px] ${theme.textMuted}`}>{sqft.toFixed(0)} sf</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                          <div className={`font-black ${theme.textMain}`}>{fmtINR(b.grandTotal)}</div>
                          <div className={`text-[10px] font-bold ${b.status === 'PAID' ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {b.status === 'VOID' ? 'VOIDED' : b.status === 'CREDITED' ? 'CREDITED' : due > 0 ? `Due: ${fmtINR(due)}` : 'PAID'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => onPreviewBill(b)}
                            className="px-2 py-1 rounded-lg bg-indigo-100 text-indigo-800 hover:bg-indigo-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" /> {b.status === 'VOID' ? 'Cancelled copy' : 'Print'}
                          </button>
                          {b.status !== 'VOID' && (
                            <button
                              type="button"
                              onClick={() => sendWhatsAppDispatch(b)}
                              className="px-2 py-1 rounded-lg bg-emerald-100 text-emerald-800 hover:bg-emerald-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="WhatsApp"
                            >
                              <Send className="w-3 h-3" />
                            </button>
                          )}
                          {b.status !== 'VOID' && (
                            <button
                              type="button"
                              onClick={() => {
                                const init = {};
                                (b.items || []).forEach((it) => {
                                  init[it.productId] = '0';
                                });
                                setReturnQtyMap(init);
                                setReturnModalBill(b);
                                setIncludeCharges(false);
                              }}
                              className="px-2 py-1 rounded-lg bg-cyan-100 text-cyan-800 hover:bg-cyan-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="Sales Return / Credit Note"
                            >
                              <RotateCcw className="w-3 h-3" /> Return
                            </button>
                          )}
                          {b.status !== 'VOID' && due > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setBillDueModal(b);
                                setBillDueAmt(String(due));
                              }}
                              className="px-2 py-1 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Wallet className="w-3 h-3" /> Pay
                            </button>
                          )}
                          {b.status !== 'VOID' && (
                            <button
                              type="button"
                              onClick={() => {
                                const reason = window.prompt(
                                  'Cancel ' + b.billNumber + ' for ' + fmtINR(b.grandTotal) + '? Remaining issued pieces will return to stock. Enter reason.'
                                );
                                if (!reason?.trim()) return;
                                try {
                                  factoryStore.voidBill(b.id, reason.trim());
                                  showToast('Cancellation queued.');
                                } catch (e) {
                                  showToast(e.message, true);
                                }
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-100 text-rose-700 hover:bg-rose-200 font-bold inline-flex items-center gap-1 cursor-pointer"
                              title="Void"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <RegisterPagination pagination={billsPage} theme={theme} />
          </div>
        </div>
      )}

      {/* TAB 3: QUOTATIONS & CREDIT NOTES (1-CLICK CONVERT + RETURNS) */}
      {subTab === 'quotes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="px-4 py-2.5 border-b border-stone-200/70 flex justify-between items-center">
              <h3 className={`text-xs font-black uppercase tracking-wider text-teal-700`}>Price Quotations / Estimates</h3>
              <button
                type="button"
                onClick={() => {
                  if (!confirmFreshDraft()) return;
                  resetDocument();
                  openQuote();
                }}
                className="text-[11px] font-bold text-teal-600 cursor-pointer"
              >
                + New Quote
              </button>
            </div>
            <div className={`divide-y ${theme.divideCls}`}>
              {(data.quotations || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-400">No quotations saved yet.</div>
              ) : (
                (data.quotations || []).map((q) => (
                  <div key={q.id} className={`p-3.5 space-y-2 text-xs ${theme.tableRowHover}`}>
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[9px] font-black">{q.billNumber}</span>
                        <div className={`font-extrabold mt-1 ${theme.textMain}`}>{q.partyName}</div>
                        <div className={`text-[10px] ${theme.textMuted}`}>
                          {q.date} • {(q.items || []).reduce((s, it) => s + Number(it.qty || 0), 0)} Sheets
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <strong className={`text-sm ${theme.textMain}`}>{fmtINR(q.grandTotal)}</strong>
                        <div className={`text-[10px] font-bold ${q.status === 'CONVERTED' ? 'text-emerald-600' : 'text-teal-600'}`}>
                          {q.status === 'CONVERTED' || q.status === 'ORDERED' ? <><ArrowRight aria-hidden="true" className="inline-block size-3 align-middle" /> {q.status === 'CONVERTED' ? q.convertedBillNo : q.orderNumber}</> : 'OPEN QUOTE'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPreviewBill(q)}
                        className="px-2.5 py-1 rounded-lg bg-teal-100 text-teal-800 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" /> Print Quote
                      </button>
                      {q.status === 'OPEN' && (
                        <>
                          <button
                            type="button"
                            className="px-2.5 py-1 rounded-lg bg-teal-100 text-teal-900 font-bold"
                            onClick={() => onPreviewBill(commercialPrintDocument(q, 'PROFORMA'))}
                          >
                            Print Proforma
                          </button>
                          <button
                            type="button"
                            className="rounded-lg bg-emerald-700 px-2.5 py-1 font-bold text-white"
                            onClick={() => {
                              const deliveryDate = window.prompt('Promised delivery date (YYYY-MM-DD)', todayISO());
                              if (deliveryDate === null) return;
                              try {
                                const order = factoryStore.createSalesOrderFromQuote(q.id, { deliveryDate });
                                showToast(`Sales order ${order.orderNumber} created.`);
                              } catch (error) {
                                showToast(error.message, true);
                              }
                            }}
                          >
                            Create Sales Order
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!confirmInvoiceProfile('GST')) return;
                              try {
                                const b = factoryStore.convertQuotationToBill(q.id, 'GST');
                                if (b) { showToast('Converted ' + q.billNumber + ' to ' + b.billNumber); onPreviewBill(b); }
                              } catch (error) { showToast(error.message, true); }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3 h-3" /> Convert to GST
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!confirmInvoiceProfile('NON_GST')) return;
                              try {
                                const b = factoryStore.convertQuotationToBill(q.id, 'NON_GST');
                                if (b) { showToast('Converted ' + q.billNumber + ' to ' + b.billNumber); onPreviewBill(b); }
                              } catch (error) { showToast(error.message, true); }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-400 text-zinc-950 font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3 h-3" /> Convert to Non-GST Bill
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={`${theme.cardBg} rounded-2xl overflow-hidden lg:col-span-2`}>
            <h3 className="border-b border-stone-200 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-emerald-800">Sales Orders</h3>
            <div className={`divide-y ${theme.divideCls}`}>
              {(data.salesOrders || []).length === 0 && <p className="p-4 text-xs text-stone-500">Create an order from an open quotation.</p>}
              {(data.salesOrders || []).map((order) => (
                <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                  <div>
                    <strong>
                      {order.orderNumber} · {order.partyName}
                    </strong>
                    <p className="text-stone-600">
                      {order.status} · {order.items.reduce((sum, item) => sum + Number(item.qty || 0), 0)} sheets · Promised {order.deliveryDate}
                      {order.quoteId && (
                        <> · Quote {order.quoteNumber || quoteNumbers.get(order.quoteId) || (order.status === 'OPEN' && order.billNumber) || 'unavailable'}</>
                      )}
                    </p>
                  </div>
                  {order.status !== 'CANCELLED' && (
                    <button
                      type="button"
                      className="rounded-lg bg-teal-100 px-2.5 py-1 font-bold text-teal-900"
                      onClick={() => onPreviewBill(commercialPrintDocument(order, 'ORDER_SLIP'))}
                    >
                      Print Order Slip
                    </button>
                  )}
                  {order.status === 'OPEN' && (
                    <div className="flex flex-wrap gap-2">
                      {['GST', 'NON_GST'].map((type) => (
                        <button
                          key={type}
                          type="button"
                          className="rounded-lg bg-indigo-600 px-2.5 py-1 font-bold text-white"
                          onClick={() => {
                            if (!confirmInvoiceProfile(type)) return;
                            try {
                              const bill = factoryStore.convertSalesOrderToBill(order.id, type);
                              showToast(`Billed ${order.orderNumber} as ${bill.billNumber}.`);
                              onPreviewBill(bill);
                            } catch (error) {
                              showToast(error.message, true);
                            }
                          }}
                        >
                          Bill as {type === 'GST' ? 'GST' : 'Non-GST Bill'}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="rounded-lg bg-rose-100 px-2.5 py-1 font-bold text-rose-800"
                        onClick={() => {
                          const reason = window.prompt('Reason to cancel sales order');
                          if (reason !== null)
                            try {
                              factoryStore.cancelSalesOrder(order.id, reason);
                              showToast('Sales order cancelled.');
                            } catch (error) {
                              showToast(error.message, true);
                            }
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {order.status === 'BILLED' && <span className="font-semibold text-emerald-800">Invoice {order.billNumber}</span>}
                </div>
              ))}
            </div>
          </div>

          <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
            <div className="px-4 py-2.5 border-b border-stone-200/70">
              <h3 className="text-xs font-black uppercase tracking-wider text-rose-600">Sales Returns / Credit Notes</h3>
            </div>
            <div className={`divide-y ${theme.divideCls}`}>
              {(data.creditNotes || []).length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-400">No returns issued yet. Click "Return" on any Bill in Register.</div>
              ) : (
                (data.creditNotes || []).map((cn) => (
                  <div key={cn.id} className={`p-3.5 flex items-center justify-between gap-2 text-xs ${theme.tableRowHover}`}>
                    <div>
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[9px] font-black">{cn.billNumber}</span>
                      <div className={`font-extrabold mt-1 ${theme.textMain}`}>{cn.partyName}</div>
                      <div className={`text-[10px] ${theme.textMuted}`}>
                        Orig: {cn.origBillNumber} • {cn.reason}
                      </div>
                    </div>
                    <div className="text-right space-y-1">
                      <div className="font-mono font-black text-rose-600">-{fmtINR(cn.grandTotal)}</div>
                      <button
                        type="button"
                        onClick={() => onPreviewBill(cn)}
                        className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" /> Print CN
                      </button>
                      {Number(cn.refundDue || 0) > Number(cn.refundPaid || 0) && (
                        <button
                          type="button"
                          className="block rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-900"
                          onClick={() => {
                            const due = Number(cn.refundDue || 0) - Number(cn.refundPaid || 0);
                            const amount = window.prompt(`Refund due ${fmtINR(due)}. Enter amount paid to customer:`, String(due));
                            if (amount === null) return;
                            try {
                              factoryStore.payCustomerRefund({ creditNoteId: cn.id, amount: Number(amount) });
                              showToast('Customer refund recorded.');
                            } catch (error) {
                              showToast(error.message, true);
                            }
                          }}
                        >
                          Record refund {fmtINR(Number(cn.refundDue || 0) - Number(cn.refundPaid || 0))}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1B: PUBLIC & SALES INQUIRY INBOX */}
      {subTab === 'inquiries' && (
        <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
          <div className="px-4 py-3 border-b border-stone-200/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={`text-xs font-black uppercase tracking-wider ${theme.textMain}`}>Sales Inquiry Inbox</h3>
              <p className={`text-[11px] ${theme.textMuted}`}>Website &amp; direct customer inquiries ready to convert into Quotations</p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-black">
              {(data.inquiries || []).filter((i) => i.status === 'NEW').length} New
            </span>
          </div>
          <div className={`divide-y ${theme.divideCls}`}>
            {!(data.inquiries || []).length ? (
              <p className={`p-6 text-center text-xs ${theme.textMuted}`}>No inquiries yet. Inquiries submitted on the public landing page appear here.</p>
            ) : (
              (data.inquiries || []).map((inq) => (
                <div key={inq.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-black text-indigo-600">{inquiryReference(inq)}</span>
                      <span className={`font-bold ${theme.textMain}`}>{inq.name}</span>
                      <span className={`font-mono ${theme.textMuted}`}>{inq.phone}</span>
                      {inq.city && <span className={`text-[11px] ${theme.textMuted}`}>· {inq.city}</span>}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${inq.status === 'NEW' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'}`}
                      >
                        {inq.status === 'QUOTED' && !inq.quotationId ? 'CHECK QUOTE LINK' : inq.status}
                        {inq.quotationId && <> · {quoteNumbers.get(inq.quotationId) || inq.quotationNumber || 'Quotation unavailable'}</>}
                      </span>
                    </div>
                    <p className={theme.textSoft}>
                      <strong>{inq.product}</strong> · {inq.size || inq.grade} · <strong>{inq.qty || 0} pieces</strong>
                      {inq.note ? ` — "${inq.note}"` : ''}
                    </p>
                    <p className={`text-[10px] ${theme.textMuted}`}>Received {inq.date}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {inq.quotationId ? (
                      <button type="button" className="px-3 py-1.5 rounded-xl bg-teal-100 text-teal-900 font-bold" onClick={() => setSubTab('quotes')}>
                        View Quotations
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (!confirmFreshDraft()) return;
                          if (inq.status === 'QUOTED' && !window.confirm('This older inquiry has no linked quotation. Check existing quotations first. Start a new quotation anyway?')) return;
                          try {
                            const existingParty = data.parties.find(
                              (p) => String(p.phone || '').replace(/\D/g, '').slice(-10) === String(inq.phone || '').replace(/\D/g, '').slice(-10)
                            );
                            const party = existingParty || factoryStore.addParty({ name: inq.name, phone: inq.phone, city: inq.city || 'Local' });
                            const matchedProd = findInquirySku(inq, data.finishedProducts);
                            resetDocument(matchedProd);
                            setPartyId(party.id);
                            setSourceInquiryId(inq.id);
                            if (Number(inq.qty) > 0) setDraftSheets(String(inq.qty));
                            openQuote();
                            showToast('Loaded ' + inquiryReference(inq) + ' for ' + party.name + '. Review and save the quotation.');
                          } catch (err) {
                            showToast(err.message, true);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <ArrowRightCircle className="w-3.5 h-3.5" /> Convert to Quote
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: PARTY KHATA + PASSBOOK STATEMENT */}
      {subTab === 'khata' && (
        <DataCard
          theme={theme}
          title="Party Due & Khata Register"
          search={partySearch}
          onSearch={setPartySearch}
          searchPlaceholder="Search party, city, mobile or GSTIN…"
          subtitle={`Total Market Due: ${fmtINR(data.parties.reduce((a, p) => a + Number(p.balance || 0), 0))}`}
          toolbar={
            <button
              type="button"
              onClick={() => setShowAddParty(true)}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" /> + Add Dealer
            </button>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[720px]"
            emptyText="No dealers / parties added yet. Click + Add Dealer."
            headers={[
              { label: 'Dealer / Party' },
              { label: 'City & Mobile' },
              { label: 'GSTIN' },
              { label: 'Limit', align: 'right' },
              { label: 'Balance', align: 'right' },
              { label: 'Status', align: 'center' },
              { label: 'Actions', align: 'right' },
            ]}
            rows={partyPage.rows.map((p) => {
              const pct = Math.min(100, Math.round((Number(p.balance || 0) / Math.max(1, Number(p.creditLimit || 1))) * 100));
              return (
                <tr key={p.id} className={theme.tableRowHover}>
                  <td className="px-3.5 py-2.5 font-black whitespace-nowrap">{p.name}</td>
                  <td className={`px-3.5 py-2.5 text-[11px] ${theme.textSoft}`}>{[p.city, p.phone].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="px-3.5 py-2.5 font-mono text-[10px] text-indigo-700">{p.gstin || '—'}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{fmtINR(p.creditLimit)}</td>
                  <td className={`px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${p.balance > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{fmtINR(p.balance)}</td>
                  <td className="px-3.5 py-2.5 text-center">
                    <StatusBadge tone={pct > 85 ? 'rose' : p.balance > 0 ? 'amber' : 'emerald'}>{p.balance > 0 ? `${pct}% used` : 'Clear'}</StatusBadge>
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                    <button
                      type="button"
                      onClick={() => onPreviewPassbook(p)}
                      className="px-2 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <BookOpen className="w-3 h-3" /> Passbook
                    </button>
                    {p.balance > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayModalParty(p);
                          setPayAmt(String(p.balance));
                        }}
                        className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Wallet className="w-3 h-3" /> Collect
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          />
        <RegisterPagination pagination={partyPage} theme={theme} />
        </DataCard>
      )}

      {/* Modals */}
      {showAddParty && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateParty} className={`${theme.cardBg} w-full max-w-sm rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Add Dealer / Party</h3>
            <input
              aria-label="Dealer Firm Name"
              type="text"
              placeholder="Dealer Firm Name"
              value={newParty.name}
              onChange={(e) => setNewParty({ ...newParty, name: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Customer mobile number"
                type="tel"
                required
                inputMode="tel"
                placeholder="10-digit mobile *"
                value={newParty.phone}
                onChange={(e) => setNewParty({ ...newParty, phone: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
              />
              {partyError && (
                <p role="alert" className="text-rose-700">
                  {partyError}
                </p>
              )}
              <input
                aria-label="City"
                type="text"
                placeholder="City"
                value={newParty.city}
                onChange={(e) => setNewParty({ ...newParty, city: e.target.value })}
                className={`px-3 py-2 rounded-xl ${theme.inputBg}`}
              />
            </div>
            <input
              aria-label="GSTIN (Optional)"
              type="text"
              placeholder="GSTIN (Optional)"
              value={newParty.gstin}
              onChange={(e) => setNewParty({ ...newParty, gstin: e.target.value })}
              className={`w-full px-3 py-2 rounded-xl font-mono uppercase ${theme.inputBg}`}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className={`text-[10px] font-bold ${theme.textSoft}`}>
                Credit Limit ₹
                <input
                  aria-label="Credit Limit ₹"
                  type="number"
                  min="0"
                  placeholder="Credit Limit ₹"
                  value={newParty.creditLimit}
                  onChange={(e) => setNewParty({ ...newParty, creditLimit: e.target.value })}
                  className={`mt-1 w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                />
              </label>
              <label className={`text-[10px] font-bold ${theme.textSoft}`}>
                Credit Days
                <input
                  aria-label="Credit Days"
                  type="number"
                  min="0"
                  max="365"
                  placeholder="30"
                  value={newParty.creditDays}
                  onChange={(e) => setNewParty({ ...newParty, creditDays: e.target.value })}
                  className={`mt-1 w-full px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                />
              </label>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowAddParty(false)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-black cursor-pointer">
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {payModalParty && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleReceivePayment} className={`${theme.cardBg} w-full max-w-sm rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Collect Party Payment</h3>
            <p className="font-bold text-indigo-600">
              {payModalParty.name} (Due: {fmtINR(payModalParty.balance)})
            </p>
            <Mode className={theme.inputBg + ' rounded-xl p-2'} value={paymentChannel} onChange={(e) => setChannel(e.target.value)} />{' '}
            <input
              aria-label="Pay Amt"
              type="number"
              min="0.01"
              step=".01"
              max={payModalParty.balance}
              value={payAmt}
              onChange={(e) => setPayAmt(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
              required
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setPayModalParty(null)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">
                Confirm
              </button>
            </div>
          </form>
        </div>
      )}

      {billDueModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCollectBillDue} className={`${theme.cardBg} w-full max-w-sm rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Pay Due on {billDueModal.billNumber}</h3>
            <p className="font-bold text-indigo-600">{billDueModal.partyName}</p>
            <Mode className={theme.inputBg + ' rounded-xl p-2'} value={paymentChannel} onChange={(e) => setChannel(e.target.value)} />{' '}
            <input
              aria-label="Bill Due Amt"
              type="number"
              min="0.01"
              step=".01"
              max={dueFor(data, billDueModal)}
              value={billDueAmt}
              onChange={(e) => setBillDueAmt(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl font-mono font-bold ${theme.inputBg}`}
              required
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setBillDueModal(null)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">
                Mark Received
              </button>
            </div>
          </form>
        </div>
      )}

      {returnModalBill && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleConfirmReturn} className={`${theme.cardBg} w-full max-w-md rounded-2xl p-5 space-y-3 shadow-2xl text-xs`}>
            <h3 className={`text-sm font-black ${theme.textMain}`}>Sales Return / Credit Note — {returnModalBill.billNumber}</h3>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {dispatchLines(returnModalBill, data.creditNotes).map((it) => (
                <div key={it.productId} className={`${theme.subtleBg} p-2.5 rounded-xl flex items-center justify-between gap-2`}>
                  <div className="min-w-0">
                    <div className={`font-bold truncate ${theme.textMain}`}>{it.name}</div>
                    <div className={`text-[10px] ${theme.textMuted}`}>Eligible: {it.returnable} · original prices applied in bill order</div>
                  </div>
                  <input
                    aria-label={it.name + ' return quantity'}
                    type="number"
                    min="0"
                    max={it.returnable}
                    value={returnQtyMap[it.productId] || '0'}
                    onChange={(e) => setReturnQtyMap({ ...returnQtyMap, [it.productId]: e.target.value })}
                    className={`w-20 px-2 py-1.5 rounded-lg font-mono text-right font-bold ${theme.inputBg}`}
                  />
                </div>
              ))}
            </div>
            {(returnModalBill.freightCharges > 0 || returnModalBill.loadingCharges > 0) &&
              !data.creditNotes.some((n) => n.origBillNumber === returnModalBill.billNumber && n.returnedCharges > 0) && (
                <label className="block text-xs">
                  <input type="checkbox" checked={includeCharges} onChange={(e) => setIncludeCharges(e.target.checked)} /> Also credit all loading and freight{' '}
                  {fmtINR(Number(returnModalBill.freightCharges || 0) + Number(returnModalBill.loadingCharges || 0))} plus applicable tax once. Unchecked keeps
                  the charges.
                </label>
              )}
            <input
              aria-label="Return Reason"
              type="text"
              placeholder="Return Reason"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => setReturnModalBill(null)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                Cancel
              </button>
              <button type="submit" className="flex-1 py-2 rounded-xl bg-rose-600 text-white font-black cursor-pointer">
                Issue Credit Note
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
