import React, { useMemo, useState } from 'react';
import { Layers, Plus, Search, Download, Minus, X } from 'lucide-react';
import { factoryStore } from '../services/factoryStore';
import { PLYWOOD_GRADES, GRADE_MAP, SHEET_SIZES, THICKNESS_LIST, getSizeSqFt, fmtINR, exportRowsToCSV } from '../utils/plywoodMath';

export default function StockPage({ data, theme, showToast }) {
  const [search, setSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [thickFilter, setThickFilter] = useState('ALL');
  const [sizeFilter, setSizeFilter] = useState('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const stockDialog = React.useRef(null);
  const [skuError, setSkuError] = useState('');
  React.useLayoutEffect(() => {
    if (!showAddModal) return;
    const dialog = stockDialog.current;
    dialog.showModal();
    const viewport = window.visualViewport;
    const fit = () => {
      dialog.style.setProperty('--available', (viewport?.height || innerHeight) + 'px');
      dialog.style.setProperty('--top', (viewport?.offsetTop || 0) + 'px');
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      dialog.close();
    };
  }, [showAddModal]);
  const [adjustError, setAdjustError] = useState('');

  const [newSku, setNewSku] = useState({
    name: '',
    grade: 'BWP-710',
    thickness: '18mm',
    sizeId: '8x4',
    sqftPerSheet: 32,
    sheetStock: '0',
    minStock: '50',
    ratePerSqFt: '',
    prodCostPerSqFt: '',
    godown: 'Shed A • Rack 1',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.finishedProducts.filter((p) => {
      if (gradeFilter !== 'ALL' && p.grade !== gradeFilter) return false;
      if (thickFilter !== 'ALL' && p.thickness !== thickFilter) return false;
      if (sizeFilter !== 'ALL' && p.sizeId !== sizeFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        [p.thickness, p.doorType, p.design, p.finish, p.frame, p.filling, p.sizeId].join(' ').toLowerCase().includes(q) ||
        p.godown.toLowerCase().includes(q)
      );
    });
  }, [data.finishedProducts, search, gradeFilter, thickFilter, sizeFilter]);

  const totals = useMemo(() => {
    const sheets = filtered.reduce((a, p) => a + Number(p.sheetStock || 0), 0);
    const sqft = filtered.reduce((a, p) => a + Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32), 0);
    const saleVal = filtered.reduce((a, p) => a + Number(p.sheetStock || 0) * Number(p.sqftPerSheet || 32) * Number(p.ratePerSqFt || 0), 0);
    return { sheets, sqft, saleVal };
  }, [filtered]);

  const handleAddSku = (e) => {
    e.preventDefault();
    if (!newSku.name.trim()) return;
    try {
      const [h, w, ...extra] = newSku.sizeId.toLowerCase().split(/[x×]/).map(Number);
      if (!(h > 0 && w > 0) || extra.length || !Number.isFinite(h * w)) throw Error('Enter size as height x width in feet.');
      factoryStore.addFinishedProduct({
        ...newSku,
        grade: newSku.family === 'Door' ? 'DOOR' : newSku.grade,
        doorType: newSku.family === 'Door' ? newSku.doorType : '',
        sizeId: h + 'x' + w,
        sqftPerSheet: Math.round(h * w * 100) / 100,
      });
      showToast(`Added SKU "${newSku.name}" (${newSku.thickness})`);
      setShowAddModal(false);
      setNewSku({
        name: '',
        grade: 'BWP-710',
        thickness: '18mm',
        sizeId: '8x4',
        sqftPerSheet: 32,
        sheetStock: '0',
        minStock: '50',
        ratePerSqFt: '',
        prodCostPerSqFt: '',
        godown: 'Shed A • Rack 1',
      });
    } catch (err) {
      setSkuError(err.message);
    }
  };

  const handleExport = () => {
    exportRowsToCSV(
      'plywood-godown-stock.csv',
      ['SKU Name', 'Grade', 'Thickness', 'Size', 'SqFt/Sheet', 'Ready Sheets', 'Total SqFt', 'Rate/SqFt', 'Godown'],
      filtered.map((p) => [p.name, p.grade, p.thickness, p.sizeId, p.sqftPerSheet, p.sheetStock, p.sheetStock * p.sqftPerSheet, p.ratePerSqFt, p.godown])
    );
    showToast('Godown stock matrix exported to CSV.');
  };

  const handleAdjust = (product, delta) => {
    const reason = window.prompt(`Reason for ${delta > 0 ? 'adding' : 'removing'} ${Math.abs(delta)} sheets of ${product.name}`);
    if (reason === null) return;
    try {
      factoryStore.adjustFinishedStock(product.id, delta, reason);
      setAdjustError('');
      showToast('Stock adjustment recorded.');
    } catch (error) {
      setAdjustError(error.message);
    }
  };

  return (
    <div className="space-y-3.5 animate-enter">
      {adjustError && (
        <p role="alert" className="rounded-lg bg-rose-100 p-2 text-sm text-rose-800">
          {adjustError}
        </p>
      )}
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="p-2 rounded-xl bg-blue-100 text-blue-700 shrink-0">
            <Layers className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className={`text-base sm:text-lg font-black truncate ${theme.textMain}`}>Godown Matrix</h2>
            <p className={`text-[11px] truncate ${theme.textMuted}`}>Sheets ↔ Sq.Ft • Grade × Thickness × Size</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            aria-label="Export stock CSV"
            className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer ${theme.cardBg}`}
          >
            <Download className="w-3.5 h-3.5 text-blue-600" /> <span className="hidden sm:inline">CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSkuError('');
              setShowAddModal(true);
            }}
            aria-haspopup="dialog"
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-extrabold flex items-center gap-1 shadow whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add SKU
          </button>
        </div>
      </div>

      {/* Compact 3-Metric Strip */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className={`${theme.cardBg} rounded-xl p-2.5 sm:p-3.5 border-l-4 border-l-blue-600 min-w-0`}>
          <span className={`text-[9px] sm:text-[10px] font-bold uppercase block truncate ${theme.textMuted}`}>Sheets</span>
          <div className={`text-sm sm:text-lg font-black font-mono truncate ${theme.textMain}`}>{totals.sheets.toLocaleString('en-IN')}</div>
        </div>
        <div className={`${theme.cardBg} rounded-xl p-2.5 sm:p-3.5 border-l-4 border-l-cyan-500 min-w-0`}>
          <span className={`text-[9px] sm:text-[10px] font-bold uppercase block truncate ${theme.textMuted}`}>Sq.Ft Area</span>
          <div className="text-sm sm:text-lg font-black font-mono text-cyan-600 truncate">{totals.sqft.toLocaleString('en-IN')}</div>
        </div>
        <div className={`${theme.cardBg} rounded-xl p-2.5 sm:p-3.5 border-l-4 border-l-indigo-600 min-w-0`}>
          <span className={`text-[9px] sm:text-[10px] font-bold uppercase block truncate ${theme.textMuted}`}>Sale Value</span>
          <div className="text-sm sm:text-lg font-black font-mono text-indigo-600 truncate">{fmtINR(totals.saleVal)}</div>
        </div>
      </div>

      {/* Inline Search, Selects & Non-Wrapping Grade Pills */}
      <div className={`${theme.cardBg} rounded-2xl p-3 space-y-2.5`}>
        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-blue-500 absolute left-3 top-2.5" />
            <input
              aria-label="Search plywood, thickness, rack..."
              type="text"
              placeholder="Search plywood, thickness, rack..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`w-full pl-8 pr-3 py-1.5 rounded-xl text-xs ${theme.inputBg}`}
            />
          </div>
          <select
            aria-label="Thickness filter"
            value={thickFilter}
            onChange={(e) => setThickFilter(e.target.value)}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold shrink-0 ${theme.inputBg}`}
          >
            <option value="ALL">All mm</option>
            {[...new Set([...THICKNESS_LIST, ...data.finishedProducts.map((p) => p.thickness)])].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Size filter"
            value={sizeFilter}
            onChange={(e) => setSizeFilter(e.target.value)}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold shrink-0 ${theme.inputBg}`}
          >
            <option value="ALL">All Sizes</option>
            {[...new Map([...data.finishedProducts.map((p) => ({ id: p.sizeId, label: p.sizeId })), ...SHEET_SIZES].map((s) => [s.id, s])).values()].map(
              (s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              )
            )}
          </select>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setGradeFilter('ALL')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              gradeFilter === 'ALL' ? 'bg-blue-600 text-white shadow-xs' : `${theme.subtleBg} ${theme.textSoft}`
            }`}
          >
            All ({data.finishedProducts.length})
          </button>
          {PLYWOOD_GRADES.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGradeFilter(g.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer ${
                gradeFilter === g.id ? 'bg-blue-600 text-white shadow-xs' : `${theme.subtleBg} ${theme.textSoft}`
              }`}
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${g.dot}`} />
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Matrix Table */}
      <div className={`${theme.cardBg} rounded-2xl overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[660px] text-left text-xs">
            <thead className={theme.tableHead}>
              <tr>
                <th className="px-3 py-2.5">Plywood SKU &amp; Rack</th>
                <th className="px-3 py-2.5">Spec</th>
                <th className="px-3 py-2.5 text-right">Stock</th>
                <th className="px-3 py-2.5 text-right">Rate/Sq.Ft</th>
                <th className="px-3 py-2.5 text-right">Sheet ₹</th>
                <th className="px-3 py-2.5 text-center">Adjust</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${theme.divideCls}`}>
              {filtered.map((p) => {
                const grade = GRADE_MAP[p.grade] || PLYWOOD_GRADES[2];
                const isLow = Number(p.sheetStock) <= Number(p.minStock);
                const totalArea = Number(p.sheetStock) * Number(p.sqftPerSheet);
                const perSheetRate = Math.round(Number(p.ratePerSqFt) * Number(p.sqftPerSheet));
                return (
                  <tr key={p.id} className={theme.tableRowHover}>
                    <td className="px-3 py-2.5">
                      <div className={`font-extrabold ${theme.textMain}`}>{p.name}</div>
                      <div className={`text-[10px] ${theme.textMuted}`}>{p.godown}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className={`inline-block text-[9px] font-extrabold px-2 py-0.5 rounded-full border ${grade.badgeBg}`}>
                        {p.doorType || grade.label} {p.design} {p.finish} {p.skuCode}
                      </span>
                      <div className={`text-[11px] font-mono font-bold mt-0.5 ${theme.textSoft}`}>
                        {p.thickness} • {p.sizeId.replace('x', '×')} ({p.sqftPerSheet} sf)
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono">
                      <span className={`font-black ${isLow ? 'text-rose-600' : 'text-blue-600'}`}>{p.sheetStock} Sh</span>
                      <div className={`text-[10px] ${theme.textMuted}`}>{totalArea.toLocaleString('en-IN')} sf</div>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <input
                        aria-label="Rate Per Sq Ft"
                        type="number"
                        min="0"
                        value={p.ratePerSqFt}
                        onChange={(e) => factoryStore.updateFinishedRate(p.id, e.target.value)}
                        className={`w-16 px-2 py-1 rounded-lg text-right font-mono font-bold text-xs ${theme.inputBg}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap font-mono">
                      <div className={`font-black ${theme.textMain}`}>{fmtINR(perSheetRate)}</div>
                      <div className="text-[10px] text-emerald-600 font-bold">
                        +{fmtINR((Number(p.ratePerSqFt) - Number(p.prodCostPerSqFt)) * Number(p.sqftPerSheet))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleAdjust(p, -5)}
                          className="p-1 rounded-lg bg-rose-100 text-rose-700 hover:bg-rose-200 cursor-pointer"
                          title="Remove 5 sheets with reason"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjust(p, 5)}
                          className="p-1 rounded-lg bg-emerald-100 text-emerald-700 hover:bg-emerald-200 cursor-pointer"
                          title="Add 5 sheets with reason"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <details className={`${theme.cardBg} rounded-xl p-3 text-xs`}>
        <summary className="cursor-pointer font-bold">Stock adjustment history ({(data.stockAdjustments || []).length})</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full min-w-[520px] text-left">
            <thead>
              <tr>
                <th>Date</th>
                <th>Product</th>
                <th>Change</th>
                <th>Before → After</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {(data.stockAdjustments || []).map((item) => (
                <tr key={item.id} className="border-t">
                  <td className="py-2">{item.date}</td>
                  <td>{item.productName}</td>
                  <td>
                    {item.delta > 0 ? '+' : ''}
                    {item.delta}
                  </td>
                  <td>
                    {item.before} → {item.after}
                  </td>
                  <td>{item.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {/* Add Plywood SKU Modal */}
      {showAddModal && (
        <dialog
          ref={stockDialog}
          className={'stock-dialog ' + theme.cardBg + ' ' + theme.textMain}
          aria-labelledby="stock-title"
          onCancel={() => setShowAddModal(false)}
        >
          <form onSubmit={handleAddSku} className="stock-form text-xs">
            <div className="flex items-center justify-between border-b border-stone-400/20 px-4 py-3">
              <h3 id="stock-title" className="font-black text-base">
                Add stock · New product
              </h3>
              <button type="button" aria-label="Close add stock" className="rounded-lg p-2" onClick={() => setShowAddModal(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="stock-fields grid gap-3 px-4 py-3">
              <label>
                Product family
                <select
                  aria-label="Product family"
                  className={theme.inputBg + ' rounded-xl p-2'}
                  value={newSku.family || 'Plywood'}
                  onChange={(e) =>
                    setNewSku({
                      ...newSku,
                      doorType: '',
                      frame: '',
                      filling: '',
                      face: '',
                      finish: '',
                      design: '',
                      family: e.target.value,
                      grade: e.target.value === 'Door' ? 'DOOR' : 'BWP-710',
                    })
                  }
                >
                  <option>Plywood</option>
                  <option>Door</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  SKU code
                  <input
                    aria-label="Unique SKU"
                    placeholder="SKU code (auto)"
                    className={theme.inputBg + ' p-2'}
                    value={newSku.skuCode || ''}
                    onChange={(e) => setNewSku({ ...newSku, skuCode: e.target.value })}
                  />
                </label>
                <label>
                  Item HSN
                  <input
                    aria-label="Item HSN"
                    placeholder="Item HSN"
                    className={theme.inputBg + ' p-2'}
                    value={newSku.hsnCode || ''}
                    onChange={(e) => setNewSku({ ...newSku, hsnCode: e.target.value })}
                  />
                </label>
              </div>{' '}
              {newSku.family === 'Door' && (
                <div className="grid grid-cols-2 gap-2">
                  {['doorType', 'frame', 'filling', 'face', 'finish', 'design'].map((k) => (
                    <label key={k} className="capitalize">
                      {k === 'doorType' ? 'Door type' : k}
                      <input
                        key={k}
                        required={k === 'doorType'}
                        list={k === 'doorType' ? 'door-types' : undefined}
                        placeholder={k === 'doorType' ? 'Door type or custom' : k}
                        className={theme.inputBg + ' rounded-xl p-2 min-w-0'}
                        value={newSku[k] || ''}
                        onChange={(e) => setNewSku({ ...newSku, [k]: e.target.value })}
                      />
                    </label>
                  ))}
                  <datalist id="door-types">
                    {['Flush', 'Decorative', 'Laminated', 'Panel', 'Solid Wood', 'Moulded', 'Membrane', 'Veneer', 'WPC', 'PVC', 'Glass'].map((t) => (
                      <option key={t}>{t}</option>
                    ))}
                  </datalist>
                </div>
              )}
              <label>
                Product name
                <input
                  type="text"
                  placeholder="Product Title"
                  value={newSku.name}
                  onChange={(e) => setNewSku({ ...newSku, name: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
                  required
                />
              </label>
              <div className="grid grid-cols-3 gap-2">
                <label>
                  Grade
                  <select
                    disabled={newSku.family === 'Door'}
                    value={newSku.grade}
                    onChange={(e) => setNewSku({ ...newSku, grade: e.target.value })}
                    className={`px-2 py-2 rounded-xl ${theme.inputBg}`}
                  >
                    {PLYWOOD_GRADES.filter((g) => (newSku.family === 'Door' ? g.id === 'DOOR' : !['DOOR', 'FLUSH-DOOR'].includes(g.id))).map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Thickness
                  <input
                    required
                    aria-label="Thickness"
                    list="thicknesses"
                    className={theme.inputBg + ' rounded-xl p-2 min-w-0'}
                    value={newSku.thickness}
                    onChange={(e) => setNewSku({ ...newSku, thickness: e.target.value })}
                  />
                </label>
                <datalist id="thicknesses">
                  {THICKNESS_LIST.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </datalist>
                <label>
                  Size (ft)
                  <input
                    required
                    aria-label="Size in feet"
                    placeholder="7x3"
                    list="sizes"
                    className={theme.inputBg + ' rounded-xl p-2 min-w-0'}
                    value={newSku.sizeId}
                    onChange={(e) => setNewSku({ ...newSku, sizeId: e.target.value })}
                  />
                </label>
                <datalist id="sizes">
                  {SHEET_SIZES.map((v) => (
                    <option key={v.id}>{v.id}</option>
                  ))}
                </datalist>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  Opening pieces
                  <input
                    min="0"
                    type="number"
                    placeholder="Opening Sheets"
                    value={newSku.sheetStock}
                    onChange={(e) => setNewSku({ ...newSku, sheetStock: e.target.value })}
                    className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                    required
                  />
                </label>
                <label>
                  Low stock level
                  <input
                    min="0"
                    type="number"
                    placeholder="Min Stock Alert"
                    value={newSku.minStock}
                    onChange={(e) => setNewSku({ ...newSku, minStock: e.target.value })}
                    className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label>
                  Rate / sq ft ₹
                  <input
                    step="0.01"
                    min="0"
                    type="number"
                    placeholder="Rate / Sq.Ft ₹"
                    value={newSku.ratePerSqFt}
                    onChange={(e) => setNewSku({ ...newSku, ratePerSqFt: e.target.value })}
                    className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                    required
                  />
                </label>
                <label>
                  Cost / sq ft ₹
                  <input
                    step="0.01"
                    min="0"
                    type="number"
                    placeholder="Cost / Sq.Ft ₹"
                    value={newSku.prodCostPerSqFt}
                    onChange={(e) => setNewSku({ ...newSku, prodCostPerSqFt: e.target.value })}
                    className={`px-3 py-2 rounded-xl font-mono ${theme.inputBg}`}
                  />
                </label>
              </div>
              <label>
                Godown location
                <input
                  type="text"
                  placeholder="Godown Location"
                  value={newSku.godown}
                  onChange={(e) => setNewSku({ ...newSku, godown: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl ${theme.inputBg}`}
                />
              </label>
            </div>
            <div className="shrink-0 px-4 py-3 border-t border-stone-400/20">
              {skuError && (
                <p role="alert" className="bg-rose-50 text-rose-900 rounded-lg p-2 mb-2">
                  {skuError}
                </p>
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => setShowAddModal(false)} className={`flex-1 py-2 rounded-xl font-bold ${theme.subtleBg} cursor-pointer`}>
                  Cancel
                </button>
                <button type="submit" className="flex-1 py-2 rounded-xl bg-blue-600 text-white font-black cursor-pointer">
                  Save SKU
                </button>
              </div>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
