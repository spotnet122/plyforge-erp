import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Factory,
  Layers,
  Receipt,
  Users,
  Coins,
  Menu,
  X,
  Palette,
  Sparkles,
  CheckCircle2,
  ShieldCheck,
  Truck,
  BarChart3,
} from 'lucide-react';
import { factoryStore, FactoryStorageError } from './services/factoryStore';
import { ERP_THEMES, THEME_ORDER } from './utils/themes';
import PrintBillModal from './components/PrintBillModal';
import PrintPayslipModal from './components/PrintPayslipModal';
import PrintPassbookModal from './components/PrintPassbookModal';
const DashboardPage = React.lazy(() => import('./pages/DashboardPage'));
const ProductionPage = React.lazy(() => import('./pages/ProductionPage'));
const ContractorPage = React.lazy(() => import('./pages/ContractorPage'));
const DispatchPage = React.lazy(() => import('./pages/DispatchPage'));
const InsightsPage = React.lazy(() => import('./pages/InsightsPage'));
const StockPage = React.lazy(() => import('./pages/StockPage'));
const BillingPage = React.lazy(() => import('./pages/BillingPage'));
const WorkforcePage = React.lazy(() => import('./pages/WorkforcePage'));
const AccountsPage = React.lazy(() => import('./pages/AccountsPage'));

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, dot: 'bg-amber-400', roles: ['OWNER', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'production', label: 'Factory & Press', icon: Factory, dot: 'bg-emerald-400', roles: ['OWNER', 'MUNIM'] },
  { id: 'contractor', label: 'Contractor Jobs', icon: Factory, dot: 'bg-orange-400', roles: ['OWNER', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'stock', label: 'Godown Stock', icon: Layers, dot: 'bg-blue-400', roles: ['OWNER', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'billing', label: 'GST / Challan', icon: Receipt, dot: 'bg-indigo-400', roles: ['OWNER', 'ACCOUNTANT'] },
  { id: 'dispatch', label: 'Dispatch & Delivery', icon: Truck, dot: 'bg-teal-400', roles: ['OWNER', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'workforce', label: 'Payroll & Haziri', icon: Users, dot: 'bg-cyan-400', roles: ['OWNER', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'accounts', label: 'Accounts & Studio', icon: Coins, dot: 'bg-rose-400', roles: ['OWNER', 'ACCOUNTANT'] },
  { id: 'insights', label: 'Analytics & Advisor', icon: BarChart3, dot: 'bg-violet-400', roles: ['OWNER', 'ACCOUNTANT'] },
];

export default function App() {
  const [data, setData] = useState(() => factoryStore.getState());
  const [error, setError] = useState('');

  useEffect(() => {
    const unsubscribe = factoryStore.subscribe((next) => {
      setError('');
      setData(next);
    });
    // A failed synchronous store action stops the form's success path and keeps its inputs.
    const handleStorageError = (event) => {
      if (event.error instanceof FactoryStorageError) {
        event.preventDefault();
        setError(event.error.message);
      }
    };
    window.addEventListener('error', handleStorageError);
    return () => {
      unsubscribe();
      window.removeEventListener('error', handleStorageError);
    };
  }, []);

  if (!data) {
    const raw = factoryStore.lastStored;
    const downloadOriginal = () => {
      const url = URL.createObjectURL(new Blob([raw], { type: 'application/octet-stream' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'plyforge-original.json';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const restore = async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || !window.confirm('Replace the unreadable factory records with the selected backup?')) return;
      try {
        factoryStore.importBackupJSON(await file.text());
      } catch (cause) {
        setError(cause.message);
      }
    };
    return (
      <main className="min-h-dvh bg-slate-50 p-6 text-slate-900 grid place-items-center">
        <section className="max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h1 className="text-xl font-bold">Recover PlyForge records</h1>
          <p>{factoryStore.recovery}</p>
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button type="button" className="underline" onClick={() => window.location.reload()}>Retry opening PlyForge</button>
          {typeof raw === 'string' && (
            <div className="border-t border-slate-200 pt-4 space-y-4">
              <button type="button" className="underline" onClick={downloadOriginal}>Download original data</button>
              <label className="block">Restore a factory backup
                <input type="file" accept=".json,application/json" onChange={restore} className="block mt-1" />
              </label>
              <button type="button" className="underline text-red-700" onClick={() => {
                if (window.confirm('Replace the unreadable factory records with demo data?')) factoryStore.resetDemoData();
              }}>Replace with demo data</button>
            </div>
          )}
        </section>
      </main>
    );
  }
  return (
    <>
      {error && (
        <div role="alert" className="no-print fixed bottom-4 inset-x-4 z-[100] mx-auto max-w-lg rounded-xl bg-red-950 text-white p-4 shadow-xl">
          {error} <button type="button" className="underline" onClick={() => setError('')}>Dismiss</button>
        </div>
      )}
      <FactoryApp data={data} />
    </>
  );
}

function FactoryApp({ data }) {
  const [activeNav, setActiveNav] = useState('dashboard');
  const [initialBillMode, setInitialBillMode] = useState('GST');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [previewBill, setPreviewBill] = useState(null);
  const [previewPayslip, setPreviewPayslip] = useState(null);
  const [previewPassbookParty, setPreviewPassbookParty] = useState(null);

  const showToast = (msg) => {
    setToast(msg);
    window.clearTimeout(window.__plyToastTimer);
    window.__plyToastTimer = window.setTimeout(() => setToast(''), 3200);
  };

  const activeThemeKey = data.settings?.activeTheme || 'teak';
  const theme = ERP_THEMES[activeThemeKey] || ERP_THEMES.teak;
  const activeRole = data.settings?.activeRole || 'OWNER';
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(activeRole));

  useEffect(() => {
    if (!visibleNav.some((n) => n.id === activeNav)) {
      setActiveNav('dashboard');
    }
  }, [activeRole, activeNav, visibleNav]);

  const handleNavigate = (navId) => {
    if (visibleNav.some((n) => n.id === navId)) {
      setActiveNav(navId);
      setMobileMenuOpen(false);
    }
  };

  const handleStartBill = (mode) => {
    setInitialBillMode(mode);
    setActiveNav('billing');
    setMobileMenuOpen(false);
  };

  return (
    <div className={`print-shell h-dvh max-h-dvh w-full overflow-hidden flex ${theme.canvasBg} transition-colors duration-200`}>
      {toast && (
        <div className="no-print fixed bottom-4 right-4 z-50 bg-zinc-950 text-amber-300 px-3.5 py-2 rounded-xl shadow-2xl border border-amber-400/40 text-xs font-extrabold flex items-center gap-2 animate-enter max-w-[90vw]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">{toast}</span>
        </div>
      )}

      {mobileMenuOpen && (
        <div onClick={() => setMobileMenuOpen(false)} className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden" />
      )}

      {/* Strictly Fixed Non-Scrolling Left Sidebar */}
      <aside
        className={`no-print fixed lg:static top-0 left-0 z-50 h-dvh w-60 shrink-0 flex flex-col justify-between overflow-hidden transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${theme.sidebarBg} border-r ${theme.sidebarBorder}`}
      >
        <div className="p-3.5 space-y-3.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${theme.sidebarBrandBox}`}>
                PF
              </div>
              <div className="min-w-0">
                <div className="font-black text-sm tracking-tight truncate">PlyForge ERP</div>
                <div className="text-[10px] opacity-75 truncate">{data.settings.factoryName}</div>
              </div>
            </div>
            <button type="button" onClick={() => setMobileMenuOpen(false)} className="lg:hidden p-1 rounded-lg bg-white/10 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full px-3 py-2 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
                    isActive ? theme.sidebarActive : theme.sidebarHover
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-zinc-950/50' : item.dot}`} />
                </button>
              );
            })}
          </nav>

          <div className="p-2.5 rounded-xl bg-white/8 border border-white/10 text-[10px] space-y-1">
            <div className="font-black text-amber-300 flex items-center gap-1">
              <Sparkles className="w-3 h-3 shrink-0" /> Client Review Demo
            </div>
            <p className="opacity-75 leading-relaxed">
              Review factory workflows with sample records. Shared access requires Cloud DB &amp; Auth.
            </p>
          </div>
        </div>

        <div className="p-3.5 border-t border-white/10 text-[10px] opacity-75 flex items-center justify-between">
          <span>Spotnet Services</span>
          <span className="font-mono font-bold">v1.1</span>
        </div>
      </aside>

      {/* Right Fixed Header + Independent Scrollable Content */}
      <div className="flex-1 min-w-0 h-dvh flex flex-col overflow-hidden">
        <header className={`no-print flex-none z-30 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 ${theme.topbarBg}`}>
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-xl bg-amber-500/15 text-amber-600 cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-black text-sm sm:text-base truncate">
              {NAV_ITEMS.find((n) => n.id === activeNav)?.label}
            </h1>
          </div>

          {/* Inline Role Switcher + Theme Dots */}
          <div className="flex items-center gap-2 shrink-0">
            <div className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] font-bold ${theme.subtleBg}`}>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <select
                value={activeRole}
                onChange={(e) => {
                  factoryStore.updateSettings({ activeRole: e.target.value });
                  showToast(`Switched view to ${e.target.value}`);
                }}
                className="bg-transparent font-extrabold text-[11px] outline-none cursor-pointer"
                title="Switch Role Access View"
              >
                <option value="OWNER" className="text-zinc-900">Owner</option>
                <option value="ACCOUNTANT" className="text-zinc-900">Accountant</option>
                <option value="MUNIM" className="text-zinc-900">Munim</option>
              </select>
            </div>

            <div className={`flex items-center gap-1 px-2 py-1 rounded-full border ${theme.subtleBg}`} title="Switch Theme">
              <Palette className="w-3.5 h-3.5 text-amber-600 hidden sm:block shrink-0" />
              {THEME_ORDER.map((tId) => {
                const t = ERP_THEMES[tId];
                const isSel = activeThemeKey === tId;
                return (
                  <button
                    key={tId}
                    type="button"
                    onClick={() => {
                      factoryStore.updateSettings({ activeTheme: tId });
                      showToast(`Theme: ${t.name}`);
                    }}
                    title={t.name}
                    className={`w-4 h-4 rounded-full border-2 transition cursor-pointer shrink-0 ${
                      isSel ? 'scale-115 border-amber-500 ring-2 ring-amber-400/50' : 'border-white/70 opacity-80 hover:opacity-100'
                    }`}
                    style={{ background: `linear-gradient(135deg, ${t.swatch[0]} 50%, ${t.swatch[1]} 50%)` }}
                  />
                );
              })}
            </div>
          </div>
        </header>

        <main className="no-print flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 w-full">
          <div className="max-w-7xl w-full mx-auto min-w-0">
          <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900" role="note">
            Demo only. Records are stored in this browser. Do not enter real factory or personal data.
          </p>
          <React.Suspense fallback={<p className="p-4 text-sm text-stone-600">Loading factory screen…</p>}>
          {activeNav === 'dashboard' && (
            <DashboardPage data={data} theme={theme} activeRole={activeRole} onNavigate={handleNavigate} onStartBill={handleStartBill} />
          )}
          {activeNav === 'production' && (
            <ProductionPage data={data} theme={theme} showToast={showToast} />
          )}
          {activeNav === 'contractor' && (
            <ContractorPage data={data} theme={theme} showToast={showToast} />
          )}
          {activeNav === 'stock' && (
            <StockPage data={data} theme={theme} showToast={showToast} />
          )}
          {activeNav === 'billing' && (
            <BillingPage data={data} theme={theme} initialBillType={initialBillMode} onPreviewBill={setPreviewBill} onPreviewPassbook={setPreviewPassbookParty} showToast={showToast} />
          )}
          {activeNav === 'dispatch' && (
            <DispatchPage data={data} showToast={showToast} />
          )}
          {activeNav === 'workforce' && (
            <WorkforcePage data={data} theme={theme} onPreviewPayslip={setPreviewPayslip} showToast={showToast} />
          )}
          {activeNav === 'accounts' && (
            <AccountsPage data={data} theme={theme} showToast={showToast} />
          )}
          {activeNav === 'insights' && (
            <InsightsPage data={data} showToast={showToast} />
          )}
          </React.Suspense>
          </div>
        </main>
      </div>

      <PrintBillModal bill={previewBill} settings={data.settings} onClose={() => setPreviewBill(null)} />
      <PrintPayslipModal payout={previewPayslip} settings={data.settings} onClose={() => setPreviewPayslip(null)} />
      <PrintPassbookModal party={previewPassbookParty} data={data} onClose={() => setPreviewPassbookParty(null)} />
    </div>
  );
}
