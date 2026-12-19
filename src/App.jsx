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
  Settings2,
  Truck,
  BarChart3,
  LogOut,
  UserCog,
} from 'lucide-react';
import { factoryStore, FactoryStorageError } from './services/factoryStore';
import { apiClient } from './services/apiClient';
import AuthScreen from './components/AuthScreen';
import UserAdminModal from './components/UserAdminModal';
import { ERP_THEMES, THEME_ORDER } from './utils/themes';
import PrintBillModal from './components/PrintBillModal';
import PrintPayslipModal from './components/PrintPayslipModal';
import PrintPassbookModal from './components/PrintPassbookModal';
const DashboardPage = React.lazy(() => import('./pages/DashboardPage'));
const ProductionPage = React.lazy(() => import('./pages/ProductionPage'));
const ContractorPage = React.lazy(() => import('./pages/ContractorPage'));
const DispatchPage = React.lazy(() => import('./pages/DispatchPage'));
const InsightsPage = React.lazy(() => import('./pages/InsightsPage'));
const FactoryCEOPage = React.lazy(() => import('./pages/FactoryCEOPage'));
const FactoryOperationsPanel = React.lazy(() => import('./components/FactoryOperationsPanel'));
const FactoryRecordSearch = React.lazy(() => import('./components/FactoryRecordSearch'));
const StockPage = React.lazy(() => import('./pages/StockPage'));
const BillingPage = React.lazy(() => import('./pages/BillingPage'));
const WorkforcePage = React.lazy(() => import('./pages/WorkforcePage'));
const AccountsPage = React.lazy(() => import('./pages/AccountsPage'));

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, dot: 'bg-amber-400', roles: ['OWNER', 'PURCHASE', 'STORE', 'PRODUCTION', 'QUALITY', 'SALES', 'ACCOUNTS', 'HR', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'production', label: 'Factory & Press', icon: Factory, dot: 'bg-emerald-400', roles: ['OWNER', 'PURCHASE', 'STORE', 'PRODUCTION', 'MUNIM'] },
  { id: 'contractor', label: 'Contractor Jobs', icon: Factory, dot: 'bg-orange-400', roles: ['OWNER', 'PRODUCTION', 'QUALITY', 'ACCOUNTS', 'HR', 'CONTRACTOR', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'stock', label: 'Godown Stock', icon: Layers, dot: 'bg-blue-400', roles: ['OWNER', 'PURCHASE', 'STORE', 'PRODUCTION', 'SALES', 'ACCOUNTS', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'billing', label: 'GST / Challan', icon: Receipt, dot: 'bg-indigo-400', roles: ['OWNER', 'SALES', 'ACCOUNTS', 'ACCOUNTANT'] },
  { id: 'dispatch', label: 'Dispatch & Delivery', icon: Truck, dot: 'bg-teal-400', roles: ['OWNER', 'STORE', 'SALES', 'ACCOUNTS', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'workforce', label: 'Payroll & Haziri', icon: Users, dot: 'bg-cyan-400', roles: ['OWNER', 'HR', 'ACCOUNTS', 'PRODUCTION', 'ACCOUNTANT', 'MUNIM'] },
  { id: 'accounts', label: 'Accounts & Studio', icon: Coins, dot: 'bg-rose-400', roles: ['OWNER', 'ACCOUNTS', 'ACCOUNTANT'] },
  { id: 'ceo', label: 'Factory CEO', icon: Sparkles, dot: 'bg-teal-400', roles: ['OWNER'] },
  { id: 'insights', label: 'Analytics & Advisor', icon: BarChart3, dot: 'bg-violet-400', roles: ['OWNER', 'ACCOUNTS', 'SALES', 'PRODUCTION', 'ACCOUNTANT'] },
  { id: 'settings', label: 'Settings', icon: Settings2, dot: 'bg-stone-400', roles: ['OWNER','PURCHASE','STORE','PRODUCTION','QUALITY','SALES','ACCOUNTS','HR','CONTRACTOR','ACCOUNTANT','MUNIM'] },
];

class ErpErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <main className="min-h-dvh bg-slate-50 p-6 text-slate-900 grid place-items-center">
          <section className="max-w-lg rounded-2xl border border-rose-200 bg-white p-6 space-y-3 shadow-lg">
            <h1 className="text-lg font-black text-rose-800">Something went wrong</h1>
            <p className="text-xs font-mono text-rose-700 break-words">{this.state.error?.message || String(this.state.error)}</p>
            <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white cursor-pointer">
              Reload PlyForge
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [data, setData] = useState(() => factoryStore.getState());
  const [error, setError] = useState('');
  const [authState, setAuthState] = useState({ loading: true, apiAvailable: false, initialized: false, user: null, offlineMode: false });

  const loadRemoteForUser = async (user) => {
    const remote = await apiClient.getFactoryState();
    factoryStore.applyRemoteState(remote.state, remote.version);
    let inFlight = false;
    let pendingState = null;
    const flushSync = async (nextState) => {
      pendingState = nextState;
      if (inFlight) return;
      inFlight = true;
      try {
        while (pendingState) {
          const stateToSave = pendingState;
          pendingState = null;
          const saved = await apiClient.saveFactoryState({
            state: stateToSave,
            expectedVersion: factoryStore.remoteVersion,
          });
          factoryStore.remoteVersion = saved.version;
          if (!pendingState && saved.state) {
            factoryStore.applyRemoteState(saved.state, saved.version);
          }
        }
      } catch (err) {
        pendingState = null;
        if (err.status === 409) {
          const latest = await apiClient.getFactoryState();
          factoryStore.applyRemoteState(latest.state, latest.version);
        }
        setError(err.message);
      } finally {
        inFlight = false;
      }
    };
    factoryStore.setRemoteSync((nextState) => flushSync(nextState));
    setAuthState((prev) => ({ ...prev, loading: false, user }));
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await apiClient.authStatus();
        if (cancelled) return;
        try {
          const me = await apiClient.me();
          if (cancelled) return;
          if (me.user?.mustResetPassword) {
            setAuthState({ loading: false, apiAvailable: true, initialized: true, user: me.user, offlineMode: false });
          } else {
            await loadRemoteForUser(me.user);
            if (!cancelled) setAuthState((prev) => ({ ...prev, apiAvailable: true, initialized: true, offlineMode: false }));
          }
        } catch {
          if (!cancelled) setAuthState({ loading: false, apiAvailable: true, initialized: status.initialized, user: null, offlineMode: false });
        }
      } catch {
        if (!cancelled) setAuthState({ loading: false, apiAvailable: false, initialized: false, user: null, offlineMode: false });
      }
    })();
    return () => { cancelled = true; };
  }, []);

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

  if (authState.loading) {
    return (
      <main className="min-h-dvh bg-[#172e28] text-stone-100 grid place-items-center p-6">
        <p className="text-sm font-bold tracking-wide">Opening SSM Infratech...</p>
      </main>
    );
  }

  if (!authState.user || authState.user.mustResetPassword) {
    return (
      <AuthScreen
        initialized={authState.initialized}
        apiAvailable={authState.apiAvailable}
        mustResetUser={authState.user?.mustResetPassword ? authState.user : null}
        onAuthenticated={async (user) => {
          setAuthState((prev) => ({ ...prev, loading: true, apiAvailable: true, initialized: true }));
          try {
            await loadRemoteForUser(user);
          } catch (err) {
            setError(err.message);
            setAuthState((prev) => ({ ...prev, loading: false, user: null }));
          }
        }}
      />
    );
  }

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
              <button type="button" className="underline text-emerald-700 font-semibold" onClick={() => {
                if (window.confirm('Start with a clean empty factory workspace?')) {
                  factoryStore.recovery = null;
                  factoryStore.startEmptyFactory();
                }
              }}>Start clean empty factory</button>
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
      <ErpErrorBoundary>
        <FactoryApp
          data={data}
          key={authState.user.id}
          authUser={authState.user}
          onLogout={async () => {
            try { await apiClient.logout(); } catch {}
            factoryStore.setRemoteSync(null);
            setAuthState((prev) => ({ ...prev, user: null }));
          }}
        />
      </ErpErrorBoundary>
    </>
  );
}

function FactoryApp({ data, authUser, onLogout }) {
  const [activeNav, setActiveNav] = useState(authUser?.role === 'CONTRACTOR' ? 'contractor' : 'dashboard');
  const [showUserAdmin, setShowUserAdmin] = useState(false);
  const [initialBillMode, setInitialBillMode] = useState('GST');
  const [entryDetail, setEntryDetail] = useState('');
  const [fromOverview, setFromOverview] = useState(false);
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

  const themeStorageKey = `plyforge-workspace-theme:${authUser.id}`;
  const [personalTheme, setPersonalTheme] = useState(() => {
    try { return window.localStorage.getItem(themeStorageKey); } catch { return null; }
  });
  const activeThemeKey = (THEME_ORDER.includes(personalTheme) && personalTheme) || data.settings?.activeTheme || 'teak';
  const selectTheme = (themeId) => {
    setPersonalTheme(themeId);
    try { window.localStorage.setItem(themeStorageKey, themeId); } catch { /* Session preference still applies. */ }
  };
  const theme = ERP_THEMES[activeThemeKey] || ERP_THEMES.teak;
  const activeRole = authUser?.role || data.settings?.activeRole || 'OWNER';
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(activeRole));

  useEffect(() => {
    if (!visibleNav.some((n) => n.id === activeNav)) {
      setActiveNav(visibleNav[0]?.id || 'dashboard');
    }
  }, [activeRole, activeNav, visibleNav]);

  const handleNavigate = (navId, detail = '', fromHome = false) => {
    if (visibleNav.some((n) => n.id === navId)) {
      setEntryDetail(detail);
      setFromOverview(fromHome && navId !== 'dashboard');
      setActiveNav(navId);
      setMobileMenuOpen(false);
    }
  };

  const handleStartBill = (mode) => {
    setInitialBillMode(mode);
    setEntryDetail('new');
    setFromOverview(true);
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
        <div className="min-h-0 flex-1 p-3.5 space-y-3.5 overflow-y-auto">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm shrink-0 ${theme.sidebarBrandBox}`}>
                <svg aria-hidden="true" viewBox="0 0 32 32" width="26" height="26" fill="none"><path d="M4 11.5 16 5l12 6.5L16 18 4 11.5Z" fill="currentColor"/><path d="m5 17 11 6 11-6m-22 5 11 6 11-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </div>
              <div className="min-w-0">
                <div className="font-black text-sm tracking-tight truncate">{data.settings.factoryName || 'SSM Infratech'}</div>
                <div className="text-[10px] opacity-75 truncate">Factory Management</div>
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
                  aria-current={isActive ? 'page' : undefined}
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
              <Sparkles className="w-3 h-3 shrink-0" /> Live Factory Portal
            </div>
            <p className="opacity-75 leading-relaxed">
              Production, stock, billing &amp; contractor records synced securely.
            </p>
          </div>
        </div>

        <div className="p-3.5 border-t border-white/10 text-[10px] opacity-75 flex items-center justify-between">
          <span>SSM Infratech</span>
          <span className="font-semibold">Production</span>
        </div>
      </aside>

      {/* Right Fixed Header + Independent Scrollable Content */}
      <div className="flex-1 min-w-0 h-dvh flex flex-col overflow-hidden">
        <header className={`no-print ${activeNav === 'dashboard' ? 'lg:hidden' : ''} flex-none z-30 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 ${theme.topbarBg}`}>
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
              {activeNav === 'dashboard' ? (data.settings.factoryName || 'SSM Infratech') : NAV_ITEMS.find((n) => n.id === activeNav)?.label}
            </h1>
          </div>

        </header>

        <main className="no-print flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 w-full">
          <div className="max-w-7xl w-full mx-auto min-w-0">
          {fromOverview && activeNav !== 'dashboard' && <button type="button" className="mb-3 inline-flex min-h-9 items-center rounded-lg border border-stone-400/30 px-3 text-xs font-extrabold" onClick={() => handleNavigate('dashboard')}>‹ Back to Overview</button>}
          <React.Suspense fallback={<p className="p-4 text-sm text-stone-600">Loading...</p>}>
          {activeNav === 'settings' && (
            <section className="grid gap-4 sm:grid-cols-2">
              <div className={theme.cardBg + ' rounded-2xl p-5 space-y-3'}>
                <h2 className="text-sm font-black flex items-center gap-2"><Palette size={17}/> Appearance</h2>
                <p className={'text-xs ' + theme.textMuted}>Your workspace theme on this browser.</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Workspace theme">
                  {THEME_ORDER.map(id => {
                    const option = ERP_THEMES[id];
                    return <button type="button" key={id} aria-pressed={activeThemeKey === id} onClick={() => selectTheme(id)} className={'flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold border ' + (activeThemeKey === id ? 'border-teal-500' : 'border-stone-400/30')}>
                      <span aria-hidden="true" className="w-4 h-4 rounded-full" style={{ background: `linear-gradient(135deg, ${option.swatch[0]} 50%, ${option.swatch[1]} 50%)` }}/>{option.name}
                    </button>;
                  })}
                </div>
              </div>
              <div className={theme.cardBg + ' rounded-2xl p-5 space-y-3'}>
                <h2 className="text-sm font-black">Account</h2>
                <p className="text-xs">{authUser.name} · {authUser.role}</p>
                <div className="flex flex-wrap gap-2">
                  {authUser.role === 'OWNER' && <button type="button" onClick={() => setShowUserAdmin(true)} className="flex items-center gap-2 rounded-xl border border-stone-400/30 px-3 py-2 text-xs font-bold"><UserCog size={15}/> Staff &amp; activity</button>}
                  <button type="button" onClick={onLogout} className="flex items-center gap-2 rounded-xl border border-stone-400/30 px-3 py-2 text-xs font-bold"><LogOut size={15}/> Sign out</button>
                </div>
              </div>
              {authUser.role === 'OWNER' && (
                <div className="min-w-0 sm:col-span-2">
                  <AccountsPage settingsOnly data={data} theme={theme} activeRole={authUser.role} showToast={showToast} />
                </div>
              )}
            </section>
          )}
          {activeNav === 'dashboard' && (
            <DashboardPage data={data} theme={theme} activeRole={activeRole} onNavigate={(id,detail) => handleNavigate(id,detail,true)} onStartBill={handleStartBill} />
          )}
          {activeNav === 'production' && (
            <ProductionPage data={data} theme={theme} showToast={showToast} initialSection={entryDetail} />
          )}
          {activeNav === 'contractor' && (
            <ContractorPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} initialJobId={entryDetail} />
          )}
          {activeNav === 'stock' && (
            <StockPage data={data} theme={theme} showToast={showToast} />
          )}
          {activeNav === 'billing' && (
            <BillingPage data={data} theme={theme} initialBillType={initialBillMode} initialSection={entryDetail} onPreviewBill={setPreviewBill} onPreviewPassbook={setPreviewPassbookParty} showToast={showToast} />
          )}
          {activeNav === 'dispatch' && (
            <DispatchPage data={data} theme={theme} showToast={showToast} initialBillId={entryDetail} />
          )}
          {activeNav === 'workforce' && (
            <WorkforcePage data={data} theme={theme} onPreviewPayslip={setPreviewPayslip} showToast={showToast} />
          )}
          {activeNav === 'accounts' && (
            <AccountsPage data={data} theme={theme} showToast={showToast} />
          )}
          {activeNav === 'ceo' && activeRole === 'OWNER' && (
            <>
              <FactoryCEOPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} onNavigate={handleNavigate} onSaveAction={(action) => factoryStore.saveCEOAction(action)} />
              <FactoryOperationsPanel data={data} theme={theme} showToast={showToast} onSave={(type, row) => factoryStore.saveCEOOperations(type, row)} />
              <FactoryRecordSearch theme={theme} connected={Boolean(authUser)} />
            </>
          )}
          {activeNav === 'insights' && (
            <InsightsPage data={data} theme={theme} showToast={showToast} />
          )}
          </React.Suspense>
          </div>
        </main>
      </div>

      <PrintBillModal bill={previewBill} settings={data.settings} onClose={() => setPreviewBill(null)} />
      <PrintPayslipModal payout={previewPayslip} settings={data.settings} employees={data.employees} onClose={() => setPreviewPayslip(null)} />
      <PrintPassbookModal party={previewPassbookParty} data={data} onClose={() => setPreviewPassbookParty(null)} />
      {authUser.role === 'OWNER' && showUserAdmin && (
        <UserAdminModal
          contractors={data.contractors || []}
          onClose={() => setShowUserAdmin(false)}
          showToast={showToast}
        />
      )}
    </div>
  );
}

