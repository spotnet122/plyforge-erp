import { ArrowRight } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Layers, Plus, Download, Minus } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { PLYWOOD_GRADES, GRADE_MAP, SHEET_SIZES, THICKNESS_LIST, fmtINR, exportRowsToCSV } from '../utils/plywoodMath';
import { confirmedStockRate } from '../utils/stockRateEntry';
import { AppModal, DataCard, DataTable, Field, KpiRow, PageHeader, StatusBadge, TabBar, themeOf } from '../components/ErpUI.jsx';

export default function StockPage({ controlledTab, onTabChange, data, theme, activeRole = 'OWNER', showToast }) {
  const t = themeOf(theme);
  const isOwner = activeRole === 'OWNER';
  const inputCls = `w-full px-3 py-2 rounded-xl text-xs ${t.inputBg}`;
  const btnPrimary = 'px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap';
  const btnSubtle = `px-3 py-2 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap ${t.subtleBg} ${t.textSoft}`;

  const [localTab, setLocalTab] = useState('stock');
  const tab = controlledTab || localTab;
  const setTab = onTabChange || setLocalTab; // 'stock' | 'history'
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [thickFilter, setThickFilter] = useState('ALL');
  const [sizeFilter, setSizeFilter] = useState('ALL');

  const [modal, setModal] = useState(null); // 'add' | 'adjust' | 'rate'
  const [modalError, setModalError] = useState('');
  const [activeProduct, setActiveProduct] = useState(null);
  const [adjForm, setAdjForm] = useState({ delta: '5', reason: '' });
  const [rateValue, setRateValue] = useState('');

  const [newSku, setNewSku] = useState({
    family: 'Plywood',
    skuCode: '',
    hsnCode: '',
    name: '',
    grade: 'BWP-710',
    thickness: '18mm',
    sizeId: '8x4',
    sheetStock: '0',
    minStock: '50',
    ratePerSqFt: '',
    prodCostPerSqFt: '',
    godown: 'Shed A • Rack 1',
    doorType: '',
    frame: '',
    filling: '',
    face: '',
    finish: '',
    design: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data.finishedProducts || []).filter((p) => {
      if (gradeFilter !== 'ALL' && p.grade !== gradeFilter) return false;
      if (thickFilter !== 'ALL' && p.thickness !== thickFilter) return false;
      if (sizeFilter !== 'ALL' && p.sizeId !== sizeFilter) return false;
      if (!q) return true;
      return [p.name, p.skuCode, p.thickness, p.doorType, p.design, p.finish, p.frame, p.filling, p.sizeId, p.godown]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [data.finishedProducts, search, gradeFilter, thickFilter, sizeFilter]);

  const totals = useMemo(() => {
    const sheets = filtered.reduce((a, p) => a + Number(p.sheetStock || 0), 0);
    const sqft = filtered.reduce((a, p) => a + Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32), 0);
    const saleVal = filtered.reduce((a, p) => a + Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32) * Number(p.ratePerSqFt || 0), 0);
    const lowCount = filtered.filter((p) => Number(p.sheetStock || 0) <= Number(p.minStock || 0)).length;
    return { sheets, sqft, saleVal, lowCount };
  }, [filtered]);

  const closeModal = () => {
    setModal(null);
    setModalError('');
    setActiveProduct(null);
  };

  const handleAddSku = (e) => {
    e.preventDefault();
    try {
      const [h, w, ...extra] = newSku.sizeId.toLowerCase().split(/[x×]/).map(Number);
      if (!(h > 0 && w > 0) || extra.length || !Number.isFinite(h * w)) throw Error('Enter size as height x width in feet (e.g. 8x4).');
      const ratePerSqFt = confirmedStockRate(newSku.ratePerSqFt);
      factoryStore.addFinishedProduct({
        ...newSku,
        ratePerSqFt,
        grade: newSku.family === 'Door' ? 'DOOR' : newSku.grade,
        doorType: newSku.family === 'Door' ? newSku.doorType : '',
        sizeId: h + 'x' + w,
        sqftPerSheet: Math.round(h * w * 100) / 100,
      });
      showToast(`Added "${newSku.name}" (${newSku.thickness}).`);
      setNewSku({
        family: 'Plywood', skuCode: '', hsnCode: '', name: '', grade: 'BWP-710', thickness: '18mm', sizeId: '8x4',
        sheetStock: '0', minStock: '50', ratePerSqFt: '', prodCostPerSqFt: '', godown: 'Shed A • Rack 1',
        doorType: '', frame: '', filling: '', face: '', finish: '', design: '',
      });
      closeModal();
    } catch (err) {
      setModalError(err.message);
    }
  };

  const handleAdjust = (e) => {
    e.preventDefault();
    if (!activeProduct) return;
    try {
      const delta = Number(adjForm.delta);
      if (!Number.isSafeInteger(delta) || delta === 0) throw Error('Enter a non-zero whole number of sheets.');
      factoryStore.adjustFinishedStock(activeProduct.id, delta, adjForm.reason);
      showToast('Stock adjustment saved.');
      closeModal();
    } catch (err) {
      setModalError(err.message);
    }
  };

  const handleSaveRate = (e) => {
    e.preventDefault();
    if (!activeProduct) return;
    try {
      const rate = confirmedStockRate(rateValue, activeProduct.ratePerSqFt, activeProduct.ratePerSqFt);
      if (rate !== Number(activeProduct.ratePerSqFt)) factoryStore.updateFinishedRate(activeProduct.id, rate);
      showToast(`Rate updated for ${activeProduct.name}.`);
      closeModal();
    } catch (err) {
      setModalError(err.message);
    }
  };

  const handleExport = () => {
    exportRowsToCSV(
      'ssm-godown-stock.csv',
      ['SKU Name', 'Grade', 'Thickness', 'Size', 'SqFt/Sheet', 'Ready Sheets', 'Total SqFt', 'Rate/SqFt', 'Godown'],
      filtered.map((p) => [p.name, p.grade, p.thickness, p.sizeId, p.sqftPerSheet, p.sheetStock, p.sheetStock * p.sqftPerSheet, p.ratePerSqFt, p.godown])
    );
    showToast('Godown stock exported to CSV.');
  };

  return (
    <div className="space-y-4 animate-enter">
      <PageHeader
        icon={Layers}
        iconCls="bg-blue-100 text-blue-700"
        title="Godown Stock"
        subtitle="Ready plywood, blockboard & flush door inventory by grade, thickness, and size."
        theme={theme}
        actions={
          <>
            <button type="button" onClick={handleExport} className={btnSubtle}>
              <Download className="w-3.5 h-3.5 inline mr-1" /> CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setModalError('');
                setModal('add');
              }}
              className={btnPrimary}
            >
              <Plus className="w-4 h-4" /> Add Product
            </button>
          </>
        }
        tabs={
          <TabBar
            theme={theme}
            active={tab}
            onChange={setTab}
            accentCls="bg-blue-600 text-white shadow-sm"
            items={[
              { id: 'stock', label: 'Ready Stock', count: (data.finishedProducts || []).length },
              { id: 'history', label: 'Adjustment Log', count: (data.stockAdjustments || []).length },
            ]}
          />
        }
      />

      <KpiRow
        theme={theme}
        items={[
          { label: 'Ready Sheets', value: totals.sheets.toLocaleString('en-IN'), hint: `${filtered.length} SKUs shown`, tone: 'sky' },
          { label: 'Total Sq.Ft', value: totals.sqft.toLocaleString('en-IN'), hint: 'Saleable area', tone: 'teal' },
          { label: 'Low Stock SKUs', value: totals.lowCount, hint: 'At or below minimum', tone: totals.lowCount ? 'rose' : 'emerald' },
          ...(isOwner
            ? [{ label: 'Est. Sale Value', value: fmtINR(totals.saleVal), hint: 'At current rate/Sq.Ft', tone: 'indigo' }]
            : [{ label: 'Stock Adjustments', value: (data.stockAdjustments || []).length, hint: 'Audited entries', tone: 'indigo' }]),
        ]}
      />

      {tab === 'stock' && (
        <DataCard
          theme={theme}
          title="Finished Products Matrix"
          subtitle="Click Adjust or Rate to update any SKU safely in a popup."
          search={search}
          onSearch={setSearch}
          searchPlaceholder="Search product, rack, mm..."
          toolbar={
            <>
              <select value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${t.inputBg}`}>
                <option value="ALL">All Grades</option>
                {PLYWOOD_GRADES.map((g) => <option key={g.id} value={g.id}>{g.label || g.id}</option>)}
              </select>
              <select value={thickFilter} onChange={(e) => setThickFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${t.inputBg}`}>
                <option value="ALL">All mm</option>
                {[...new Set([...THICKNESS_LIST, ...(data.finishedProducts || []).map((p) => p.thickness)])].map((mm) => (
                  <option key={mm} value={mm}>{mm}</option>
                ))}
              </select>
              <select value={sizeFilter} onChange={(e) => setSizeFilter(e.target.value)} className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${t.inputBg}`}>
                <option value="ALL">All Sizes</option>
                {[...new Set([...SHEET_SIZES.map((s) => s.id), ...(data.finishedProducts || []).map((p) => p.sizeId)])].map((sz) => (
                  <option key={sz} value={sz}>{sz.replace('x', '×')}</option>
                ))}
              </select>
            </>
          }
        >
          <DataTable
            theme={theme}
            minWidth="min-w-[820px]"
            emptyText="No products match your filter. Click Add Product to create a SKU."
            headers={[
              { label: 'Product / Rack' },
              { label: 'Grade & Size' },
              { label: 'Sheets', align: 'right' },
              { label: 'Sq.Ft', align: 'right' },
              { label: 'Rate / Sq.Ft', align: 'right' },
              ...(isOwner ? [{ label: 'Cost / Margin', align: 'right' }] : []),
              { label: 'Status', align: 'center' },
              { label: 'Actions', align: 'right' },
            ]}
            rows={filtered.map((p) => {
              const isLow = Number(p.sheetStock || 0) <= Number(p.minStock || 0);
              const totalSqFt = roundNum(Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32));
              const cost = Number(p.prodCostPerSqFt || 0);
              const margin = cost > 0 && Number(p.ratePerSqFt || 0) > 0 ? Math.round(((Number(p.ratePerSqFt) - cost) / Number(p.ratePerSqFt)) * 100) : null;
              return (
                <tr key={p.id} className={t.tableRowHover}>
                  <td className="px-3.5 py-2.5">
                    <div className="font-black">{p.name}</div>
                    <div className={`text-[10px] ${t.textMuted}`}>{[p.skuCode, p.godown].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <StatusBadge tone="sky">{GRADE_MAP[p.grade]?.short || p.grade}</StatusBadge>
                    <div className={`text-[10px] mt-0.5 font-mono ${t.textSoft}`}>
                      {p.thickness} · {String(p.sizeId || '').replace('x', '×')}
                    </div>
                  </td>
                  <td className={`px-3.5 py-2.5 text-right font-mono font-black tabular-nums ${isLow ? 'text-rose-600' : ''}`}>
                    {Number(p.sheetStock || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{totalSqFt.toLocaleString('en-IN')}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-bold tabular-nums">{fmtINR(p.ratePerSqFt)}</td>
                  {isOwner && (
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div>{cost > 0 ? fmtINR(cost) : '—'}</div>
                      {margin != null && <div className={`text-[10px] font-bold ${margin < 10 ? 'text-rose-600' : 'text-emerald-700'}`}>{margin}% margin</div>}
                    </td>
                  )}
                  <td className="px-3.5 py-2.5 text-center">
                    <StatusBadge tone={isLow ? 'rose' : 'emerald'}>{isLow ? `Low (${p.minStock})` : 'OK'}</StatusBadge>
                  </td>
                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                    <button
                      type="button"
                      onClick={() => {
                        setModalError('');
                        setActiveProduct(p);
                        setRateValue(String(p.ratePerSqFt || ''));
                        setModal('rate');
                      }}
                      className="px-2 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-800 text-[11px] font-bold cursor-pointer"
                    >
                      Rate
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalError('');
                        setActiveProduct(p);
                        setAdjForm({ delta: '-5', reason: '' });
                        setModal('adjust');
                      }}
                      className="px-2 py-1 rounded-lg bg-stone-200 hover:bg-stone-300 text-stone-800 text-[11px] font-bold cursor-pointer inline-flex items-center gap-0.5"
                    >
                      <Minus className="w-3 h-3" /><Plus className="w-3 h-3" /> Adjust
                    </button>
                  </td>
                </tr>
              );
            })}
          />
        </DataCard>
      )}

      {tab === 'history' && (
        <DataCard theme={theme} title="Stock Adjustment History" subtitle="Every manual addition or removal requires a reason and is permanently logged.">
          <DataTable
            theme={theme}
            minWidth="min-w-[600px]"
            emptyText="No manual stock adjustments recorded yet."
            headers={[
              { label: 'Date' },
              { label: 'Product' },
              { label: 'Before → After', align: 'right' },
              { label: 'Change', align: 'right' },
              { label: 'Reason' },
            ]}
            rows={(data.stockAdjustments || []).map((item) => (
              <tr key={item.id} className={t.tableRowHover}>
                <td className={`px-3.5 py-2.5 whitespace-nowrap ${t.textMuted}`}>{item.date}</td>
                <td className="px-3.5 py-2.5 font-bold">{item.productName || item.name}</td>
                <td className="px-3.5 py-2.5 text-right font-mono">{item.beforeQty ?? '—'} <ArrowRight aria-hidden="true" className="inline-block size-3 align-middle" /> {item.afterQty ?? '—'}</td>
                <td className="px-3.5 py-2.5 text-right">
                  <StatusBadge tone={Number(item.delta || 0) >= 0 ? 'emerald' : 'rose'}>
                    {Number(item.delta || 0) >= 0 ? '+' : ''}{item.delta}
                  </StatusBadge>
                </td>
                <td className="px-3.5 py-2.5">{item.reason}</td>
              </tr>
            ))}
          />
        </DataCard>
      )}

      {/* MODAL: ADD PRODUCT */}
      <AppModal
        open={modal === 'add'}
        title="Add Finished Product"
        theme={theme}
        maxWidth="max-w-xl"
        error={modalError}
        onClose={closeModal}
        onSubmit={handleAddSku}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Product</button></>}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <Field label="Family">
            <select value={newSku.family} onChange={(e) => setNewSku({ ...newSku, family: e.target.value, grade: e.target.value === 'Door' ? 'DOOR' : 'BWP-710' })} className={inputCls}>
              <option>Plywood</option>
              <option>Door</option>
            </select>
          </Field>
          <Field label="SKU Code (optional)">
            <input type="text" value={newSku.skuCode} onChange={(e) => setNewSku({ ...newSku, skuCode: e.target.value })} className={inputCls} />
          </Field>
          <Field label="HSN (optional)">
            <input type="text" value={newSku.hsnCode} onChange={(e) => setNewSku({ ...newSku, hsnCode: e.target.value })} className={inputCls} />
          </Field>
        </div>
        <Field label="Product Name">
          <input required type="text" placeholder="e.g. BWP Marine Ply 18mm" value={newSku.name} onChange={(e) => setNewSku({ ...newSku, name: e.target.value })} className={inputCls} />
        </Field>
        <div className="grid grid-cols-3 gap-2.5">
          <Field label="Grade">
            <select disabled={newSku.family === 'Door'} value={newSku.grade} onChange={(e) => setNewSku({ ...newSku, grade: e.target.value })} className={inputCls}>
              {PLYWOOD_GRADES.filter((g) => (newSku.family === 'Door' ? g.id === 'DOOR' : !['DOOR', 'FLUSH-DOOR'].includes(g.id))).map((g) => (
                <option key={g.id} value={g.id}>{g.label || g.id}</option>
              ))}
            </select>
          </Field>
          <Field label="Thickness">
            <input required list="sku-mm" value={newSku.thickness} onChange={(e) => setNewSku({ ...newSku, thickness: e.target.value })} className={inputCls} />
            <datalist id="sku-mm">{THICKNESS_LIST.map((mm) => <option key={mm} value={mm} />)}</datalist>
          </Field>
          <Field label="Size (HxW ft)">
            <input required placeholder="8x4" value={newSku.sizeId} onChange={(e) => setNewSku({ ...newSku, sizeId: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
        </div>
        {newSku.family === 'Door' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {['doorType', 'frame', 'filling', 'face', 'finish', 'design'].map((k) => (
              <Field key={k} label={k === 'doorType' ? 'Door Type *' : k}>
                <input required={k === 'doorType'} value={newSku[k]} onChange={(e) => setNewSku({ ...newSku, [k]: e.target.value })} className={inputCls} />
              </Field>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Field label="Opening Sheets">
            <input type="number" min="0" step="1" value={newSku.sheetStock} onChange={(e) => setNewSku({ ...newSku, sheetStock: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Min Alert">
            <input type="number" min="0" step="1" value={newSku.minStock} onChange={(e) => setNewSku({ ...newSku, minStock: e.target.value })} className={`${inputCls} font-mono`} />
          </Field>
          <Field label="Sale Rate / Sq.Ft ₹">
            <input required type="number" min="0.01" step="0.01" value={newSku.ratePerSqFt} onChange={(e) => setNewSku({ ...newSku, ratePerSqFt: e.target.value })} className={`${inputCls} font-mono font-bold`} />
          </Field>
          <Field label="Godown / Rack">
            <input type="text" value={newSku.godown} onChange={(e) => setNewSku({ ...newSku, godown: e.target.value })} className={inputCls} />
          </Field>
        </div>
      </AppModal>

      {/* MODAL: ADJUST STOCK */}
      <AppModal
        open={modal === 'adjust' && Boolean(activeProduct)}
        title={`Adjust Stock — ${activeProduct?.name || ''}`}
        subtitle={`Current: ${activeProduct?.sheetStock || 0} sheets`}
        theme={theme}
        maxWidth="max-w-sm"
        error={modalError}
        onClose={closeModal}
        onSubmit={handleAdjust}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Adjustment</button></>}
      >
        <Field label="Sheets Change (+ to add, - to remove)">
          <input required type="number" step="1" value={adjForm.delta} onChange={(e) => setAdjForm({ ...adjForm, delta: e.target.value })} className={`${inputCls} font-mono font-bold`} />
        </Field>
        <Field label="Reason (required)">
          <input required type="text" placeholder="Damaged / recount / sample" value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} className={inputCls} />
        </Field>
      </AppModal>

      {/* MODAL: UPDATE RATE */}
      <AppModal
        open={modal === 'rate' && Boolean(activeProduct)}
        title={`Update Sale Rate — ${activeProduct?.name || ''}`}
        subtitle={`Current rate: ${fmtINR(activeProduct?.ratePerSqFt || 0)}/Sq.Ft`}
        theme={theme}
        maxWidth="max-w-sm"
        error={modalError}
        onClose={closeModal}
        onSubmit={handleSaveRate}
        footer={<><button type="button" onClick={closeModal} className={btnSubtle}>Cancel</button><button type="submit" className={btnPrimary}>Save Rate</button></>}
      >
        <Field label="New Rate per Sq.Ft (₹)">
          <input required type="number" min="0.01" step="0.01" value={rateValue} onChange={(e) => setRateValue(e.target.value)} className={`${inputCls} font-mono font-bold`} />
        </Field>
      </AppModal>
    </div>
  );
}

const roundNum = (n) => Math.round(n * 100) / 100;
