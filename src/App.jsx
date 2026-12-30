import { draftDescription } from './utils/recordMessages.js';
import { connect } from './services/connect.js';
import { dueFor } from './utils/finance.js';
import { Briefing, Books, Challans } from './components/Operations.jsx';
import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Factory,
  Layers,
  Receipt,
  Coins,
  Menu,
  X,
  Sparkles,
  ShieldCheck,
  Truck,
  BarChart3,
  LogOut,
  UserCog,
  Settings,
} from 'lucide-react';
import { factoryStore, FactoryStorageError } from './services/factoryStore';
import { apiClient } from './services/apiClient';
import AuthScreen from './components/AuthScreen';
import UserAdminModal from './components/UserAdminModal';
import { ERP_THEMES, THEME_ORDER } from './utils/themes';
import PrintBillModal from './components/PrintBillModal';
import PrintPayslipModal from './components/PrintPayslipModal';
import PrintPassbookModal from './components/PrintPassbookModal';
function lazyPage(loader) {
  return React.lazy(() =>
    loader().catch((err) => {
      const msg = String(err?.message || err || '');
      const isChunkError = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(msg);
      if (isChunkError) {
        try {
          if (!sessionStorage.getItem('ssm.chunkReloaded')) {
            sessionStorage.setItem('ssm.chunkReloaded', '1');
            window.location.reload();
            return new Promise(() => {});
          }
          sessionStorage.removeItem('ssm.chunkReloaded');
        } catch {
          // ignore storage errors
        }
      }
      throw err;
    }).then((mod) => {
      try {
        sessionStorage.removeItem('ssm.chunkReloaded');
      } catch {
        // ignore storage errors
      }
      return mod;
    })
  );
}
const DashboardPage = lazyPage(() => import('./pages/DashboardPage'));
const ProductionPage = lazyPage(() => import('./pages/ProductionPage'));
const ContractorPage = lazyPage(() => import('./pages/ContractorPage'));
const DispatchPage = lazyPage(() => import('./pages/DispatchPage'));
const InsightsPage = lazyPage(() => import('./pages/InsightsPage'));
const FactoryCEOPage = lazyPage(() => import('./pages/FactoryCEOPage'));
const FactoryOperationsPanel = lazyPage(() => import('./components/FactoryOperationsPanel'));
const FactoryRecordSearch = lazyPage(() => import('./components/FactoryRecordSearch'));
const StockPage = lazyPage(() => import('./pages/StockPage'));
const BillingPage = lazyPage(() => import('./pages/BillingPage'));
const WorkforcePage = lazyPage(() => import('./pages/WorkforcePage'));
const AccountsPage = lazyPage(() => import('./pages/AccountsPage'));

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard, dot: 'bg-amber-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'production', label: 'Purchase & Raw', icon: Factory, dot: 'bg-emerald-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'contractor', label: 'Contractors', icon: Truck, dot: 'bg-orange-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'stock', label: 'Godown Stock', icon: Layers, dot: 'bg-blue-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'billing', label: 'Sales & Bills', icon: Receipt, dot: 'bg-indigo-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'accounts', label: 'Hisab & Staff', icon: Coins, dot: 'bg-rose-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'ops', label: 'Daily & Weekly', icon: BarChart3, dot: 'bg-cyan-400', roles: ['OPERATOR'] },
  { id: 'insights', label: 'Profit & Advice', icon: BarChart3, dot: 'bg-violet-400', roles: ['OWNER'] },
  { id: 'settings', label: 'Settings', icon: Settings, dot: 'bg-slate-400', roles: ['OWNER'] },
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
            <p className="text-sm text-rose-700">This page could not open. Reload it and check your latest entries.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-stone-900 px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Reload SSM Infratech
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [sync, setSync] = useState(null);
  const disconnect = React.useRef(null);
  const [data, setData] = useState(() => factoryStore.getState());
  const [error, setError] = useState('');
  const [authState, setAuthState] = useState({ loading: true, apiAvailable: false, initialized: false, user: null, offlineMode: false });

  const loadRemoteForUser = async (user) => {
    const remote = await apiClient.getFactoryState();
    factoryStore.applyRemoteState(remote.state, remote.version);
    disconnect.current?.();
    disconnect.current = connect(user, setSync);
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
    return () => {
      cancelled = true;
      disconnect.current?.();
    };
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
      <>
        {' '}
        {error && <div className="p-3 bg-amber-100 text-amber-950">{error}</div>}{' '}
        <AuthScreen
          key={authState.user?.mustResetPassword ? `force-reset-${authState.user.id}` : 'auth'}
          initialized={authState.initialized}
          apiAvailable={authState.apiAvailable}
          mustResetUser={authState.user?.mustResetPassword ? authState.user : null}
          onSignOut={async () => {
            try {
              await apiClient.logout();
            } catch {
              // Clear local view even if session already expired.
            }
            setError('');
            setAuthState((prev) => ({ ...prev, loading: false, user: null }));
          }}
          onAuthenticated={async (user) => {
            if (user?.mustResetPassword) {
              setError('');
              setAuthState((prev) => ({ ...prev, loading: false, apiAvailable: true, initialized: true, user }));
              return;
            }
            setAuthState((prev) => ({ ...prev, loading: true, apiAvailable: true, initialized: true }));
            try {
              setError('');
              await loadRemoteForUser(user);
            } catch (err) {
              setError(err.message);
              setAuthState((prev) => ({ ...prev, loading: false, user: null }));
            }
          }}
        />
      </>
    );
  }

  if (!data) {
    const raw = factoryStore.lastStored;
    const downloadOriginal = () => {
      const url = URL.createObjectURL(new Blob([raw], { type: 'application/octet-stream' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'ssm-infratech-original.json';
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
          <h1 className="text-xl font-bold">Recover SSM Infratech records</h1>
          <p>{factoryStore.recovery}</p>
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Retry opening SSM Infratech
          </button>
          {typeof raw === 'string' && (
            <div className="border-t border-slate-200 pt-4 space-y-4">
              <button type="button" className="underline" onClick={downloadOriginal}>
                Download original data
              </button>
              <label className="block">
                Restore a factory backup
                <input type="file" accept=".json,application/json" onChange={restore} className="block mt-1" />
              </label>
              <button
                type="button"
                className="underline text-emerald-700 font-semibold"
                onClick={() => {
                  if (window.confirm('Start with a clean empty factory workspace?')) {
                    factoryStore.recovery = null;
                    factoryStore.startEmptyFactory();
                  }
                }}
              >
                Start clean empty factory
              </button>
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
          {error}{' '}
          <button type="button" className="underline" onClick={() => setError('')}>
            Dismiss
          </button>
        </div>
      )}
      {sync && (
        <div className="fixed inset-0 z-[999] bg-slate-950/60 grid place-items-center p-4 print:hidden" role={sync.failed ? 'alert' : 'status'}>
          <div className="max-w-lg max-h-[85vh] overflow-auto rounded-2xl bg-white text-slate-900 p-5 shadow-xl">
            <b>{sync.message}</b>
            {sync.failed && (
              <>
                <p className="text-sm my-3">Keep these drafts on this device. Try saving again before entering anything twice.</p>
                <ul className="text-sm list-disc pl-5 max-h-56 overflow-auto break-words">
                  {sync.pending.map(({ command }) => (
                    <li key={command.id}>{draftDescription(command)}</li>
                  ))}
                </ul>
                <button className="p-3 font-bold text-teal-800" onClick={sync.retry}>
                  Retry
                </button>
                <button className="p-3 font-bold" onClick={sync.download}>
                  Download drafts
                </button>
                {sync.exported && (
                  <button className="p-3 font-bold text-red-800" onClick={sync.discard}>
                    Clear downloaded drafts
                  </button>
                )}
                <button className="p-3" onClick={() => location.reload()}>
                  Reconnect
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <div inert={sync ? true : undefined} className={sync ? 'print:hidden' : ''}>
        <ErpErrorBoundary>
          <FactoryApp
            data={data}
            authUser={authState.user}
            saving={Boolean(sync)}
            onLogout={async () => {
              try {
                await apiClient.logout();
              } catch {
                setError('Sign out was not confirmed. Reconnect and retry.');
                return;
              }
              disconnect.current?.();
              factoryStore.data = null;
              setData(null);
              setAuthState((prev) => ({ ...prev, user: null }));
            }}
          />
        </ErpErrorBoundary>
      </div>
    </>
  );
}

function FactoryApp({ data, authUser, onLogout, saving }) {
  const [activeNav, setActiveNav] = useState('dashboard');
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    let live = true;
    async function check() {
      if (document.hidden) return;
      try {
        const r = await apiClient.revision();
        if (live) setNewer(r.version > factoryStore.remoteVersion);
      } catch (e) {
        if (live && e.status === 401) location.reload();
      }
    }
    const id = setInterval(check, 45000);
    window.addEventListener('focus', check);
    return () => {
      live = false;
      clearInterval(id);
      window.removeEventListener('focus', check);
    };
  }, []);
  const [showUserAdmin, setShowUserAdmin] = useState(false);
  const [initialBillMode, setInitialBillMode] = useState('GST');
  const [salesSubTab, setSalesSubTab] = useState('new');
  const [accountsSubTab, setAccountsSubTab] = useState('accounts');
  const [profitSubTab, setProfitSubTab] = useState('ceo');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const wasSaving = React.useRef(saving);
  useEffect(() => {
    if (wasSaving.current && !saving) {
      setToast((current) => current || { msg: 'Changes saved', error: false });
    }
    wasSaving.current = saving;
  }, [saving]);
  useEffect(() => {
    if (saving || !toast || toast.error) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast, saving]);
  const [previewBill, setPreviewBill] = useState(null);
  // A print preview can remain open while later receipts/refunds arrive.
  // Reload the saved invoice or credit note without disturbing commercial
  // quotation/order print views with their intentionally transformed type.
  const currentPreviewBill = !previewBill ? null
    : previewBill.billType === 'CREDIT_NOTE'
      ? data.creditNotes.find((note) => note.id === previewBill.id) || previewBill
      : ['GST', 'NON_GST'].includes(previewBill.billType)
        ? data.bills.find((bill) => bill.id === previewBill.id) || previewBill
        : previewBill;
  const [previewPayslip, setPreviewPayslip] = useState(null);
  const [previewPassbookParty, setPreviewPassbookParty] = useState(null);

  const showToast = (msg, failed = false) => {
    const error =
      failed ||
      /failed|error|cannot|invalid|blocked|exceed|before|^enter |^select |^check |^choose |already |insufficient|not saved|not found|missing|required|unable|could not/i.test(
        msg
      );
    setToast({ msg, error });
  };

  const [personalTheme, setPersonalTheme] = useState(() => {
    try {
      return localStorage.getItem('plyforge.theme.' + authUser.id);
    } catch {
      return null;
    }
  });
  const chooseTheme = (key) => {
    try {
      localStorage.setItem('plyforge.theme.' + authUser.id, key);
      setPersonalTheme(key);
      showToast('Personal theme · ' + ERP_THEMES[key].name);
    } catch {
      showToast('Unable to save personal preferences.', true);
    }
  };
  const activeThemeKey = personalTheme || data.settings?.activeTheme || 'teak';
  const theme = ERP_THEMES[activeThemeKey] || ERP_THEMES.teak;
  const activeRole = authUser?.role || data.settings?.activeRole || 'OWNER';
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(activeRole));
  // Suppress unused import lint if THEME_ORDER isn't referenced directly here
  void THEME_ORDER;

  useEffect(() => {
    if (!visibleNav.some((n) => n.id === activeNav)) {
      setActiveNav(visibleNav[0]?.id || 'dashboard');
    }
  }, [activeRole, activeNav, visibleNav]);

  const handleNavigate = (navId) => {
    const mapped =
      navId === 'dispatch' ? { nav: 'billing', sales: 'more' }
      : navId === 'workforce' ? { nav: 'accounts', accounts: 'staff' }
      : navId === 'ceo' ? { nav: activeRole === 'OWNER' ? 'insights' : 'dashboard', profit: 'ceo' }
      : { nav: navId };
    if (visibleNav.some((n) => n.id === mapped.nav)) {
      if (mapped.sales) setSalesSubTab(mapped.sales);
      if (mapped.accounts) setAccountsSubTab(mapped.accounts);
      if (mapped.profit) setProfitSubTab(mapped.profit);
      setActiveNav(mapped.nav);
      setMobileMenuOpen(false);
    }
  };

  const handleStartBill = (mode) => {
    setInitialBillMode(mode);
    setSalesSubTab('new');
    setActiveNav('billing');
    setMobileMenuOpen(false);
  };

  return (
    <div className={`print-shell h-dvh max-h-dvh w-full overflow-hidden flex ${theme.canvasBg} transition-colors duration-200`}>
      {!saving && toast && (
        <div
          role={toast.error ? 'alert' : 'status'}
          className={
            'no-print fixed bottom-3 right-3 z-[90] max-w-[92vw] sm:max-w-md text-white p-3 rounded-xl shadow text-sm flex gap-3 items-center ' +
            (toast.error ? 'bg-rose-800' : 'bg-emerald-900')
          }
        >
          <span className="break-words">
            {toast.error ? 'Check entry · ' : ''}
            {toast.msg}
          </span>
          <button type="button" className="p-2" aria-label="Dismiss message" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}

      {mobileMenuOpen && <div onClick={() => setMobileMenuOpen(false)} className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden" />}

      {/* Strictly Fixed Non-Scrolling Left Sidebar */}
      <aside
        className={`no-print fixed lg:static top-0 left-0 z-50 h-dvh w-60 shrink-0 flex flex-col justify-between overflow-hidden transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${theme.sidebarBg} border-r ${theme.sidebarBorder}`}
      >
        <div className="p-3.5 space-y-3.5 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={`${import.meta.env.BASE_URL}ssm-logo.png`}
                alt="SSM Infratech logo"
                className="w-9 h-9 rounded-xl shrink-0 shadow-sm ring-1 ring-white/15"
              />
              <div className="min-w-0">
                <div className="font-black text-sm tracking-tight truncate">{data.settings.factoryName || 'SSM Infratech'}</div>
                <div className="text-[10px] opacity-75 truncate">Factory Management</div>
              </div>
            </div>
            <button aria-label="Close" type="button" onClick={() => setMobileMenuOpen(false)} className="lg:hidden p-1 rounded-lg bg-white/10 cursor-pointer">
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
              <Sparkles className="w-3 h-3 shrink-0" /> Live Factory Portal
            </div>
            <p className="opacity-75 leading-relaxed">Production, stock, bills and contractor accounts in one place.</p>
          </div>
        </div>

        <div className="p-3.5 border-t border-white/10 text-[10px] opacity-75 flex items-center justify-between">
          <span>SSM Infratech</span>
          <span className="font-semibold">Production</span>
        </div>
      </aside>

      {/* Right Fixed Header + Independent Scrollable Content */}
      <div className="no-print flex-1 min-w-0 h-dvh flex flex-col overflow-hidden">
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
            <h1 className="font-black text-sm sm:text-base leading-tight break-words">{NAV_ITEMS.find((n) => n.id === activeNav)?.label}</h1>
          </div>

          {/* Logged-in User / Activity Log / Sign Out (Settings & Themes live exclusively in Owner Settings tab) */}
          <div className="flex items-center gap-2 shrink-0">
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${theme.subtleBg}`}>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="hidden sm:block max-w-32 truncate font-extrabold">{authUser.name}</span>
              <span className="hidden sm:block px-1.5 py-0.5 rounded bg-emerald-600/15 text-emerald-700 text-[10px] font-black">{authUser.role}</span>
              {activeRole === 'OWNER' ? (
                <button
                  type="button"
                  onClick={() => handleNavigate('settings')}
                  className="ml-1 inline-flex items-center gap-1 text-indigo-700 hover:underline cursor-pointer"
                  title="Owner Settings"
                >
                  <Settings className="w-3.5 h-3.5" /> Settings
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowUserAdmin(true)}
                  className="ml-1 inline-flex items-center gap-1 text-indigo-700 hover:underline cursor-pointer"
                  title="My activity log"
                >
                  <UserCog className="w-3.5 h-3.5" /> Log
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className="ml-1 inline-flex items-center gap-1 text-rose-700 hover:underline cursor-pointer"
                title="Sign Out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        <main className="no-print flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 w-full">
          <div className="max-w-7xl w-full mx-auto min-w-0">
            <React.Suspense fallback={<p className="p-4 text-sm text-stone-600">Loading...</p>}>
              {newer && (
                <div className="mb-3 text-xs rounded-xl bg-amber-100 text-amber-950 p-3">
                  New entries are available. Finish your current form before refreshing.{' '}
                  <button className="font-bold underline" onClick={() => location.reload()}>
                    Refresh records
                  </button>
                </div>
              )}
              {activeNav === 'dashboard' && (
                <>
                  {activeRole === 'OWNER' && <Briefing data={data} theme={theme} go={handleNavigate} compact />}
                  <DashboardPage data={data} theme={theme} activeRole={activeRole} onNavigate={handleNavigate} onStartBill={handleStartBill} />
                </>
              )}
              {activeNav === 'production' && <ProductionPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} />}
              {activeNav === 'contractor' && <ContractorPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} />}
              {activeNav === 'stock' && <StockPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} />}
              {activeNav === 'billing' && (
                <BillingPage
                  data={data}
                  theme={theme}
                  activeRole={activeRole}
                  initialBillType={initialBillMode}
                  initialSubTab={salesSubTab}
                  onPreviewBill={setPreviewBill}
                  onPreviewPassbook={setPreviewPassbookParty}
                  showToast={showToast}
                  extraDeliveryContent={
                    <>
                      <Challans data={data} theme={theme} activeRole={activeRole} showToast={showToast} />
                      <DispatchPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} />
                    </>
                  }
                />
              )}
              {activeNav === 'accounts' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-stone-950/5 border border-stone-300/60 w-fit">
                    {[
                      { id: 'accounts', label: 'Expenses' },
                      { id: 'staff', label: 'Staff & Haziri' },
                      { id: 'ca', label: 'CA Export' },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setAccountsSubTab(t.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold whitespace-nowrap cursor-pointer transition ${
                          accountsSubTab === t.id ? 'bg-amber-500 text-zinc-950 shadow' : `${theme.textSoft} hover:bg-amber-500/10`
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {accountsSubTab === 'staff' ? (
                    <WorkforcePage data={data} theme={theme} activeRole={activeRole} onPreviewPayslip={setPreviewPayslip} showToast={showToast} />
                  ) : (
                    <>
                      {accountsSubTab === 'accounts' && <Books data={data} theme={theme} showToast={showToast} />}
                      <AccountsPage
                        chooseTheme={chooseTheme}
                        activeThemeKey={activeThemeKey}
                        data={data}
                        theme={theme}
                        activeRole={activeRole}
                        showToast={showToast}
                        controlledSubTab={accountsSubTab}
                        onSubTabChange={setAccountsSubTab}
                      />
                    </>
                  )}
                </div>
              )}
              {activeNav === 'settings' && activeRole === 'OWNER' && (
                <AccountsPage
                  chooseTheme={chooseTheme}
                  activeThemeKey={activeThemeKey}
                  data={data}
                  theme={theme}
                  activeRole={activeRole}
                  showToast={showToast}
                  controlledSubTab="themes"
                  onOpenUserAdmin={() => setShowUserAdmin(true)}
                />
              )}
              {activeNav === 'ops' && activeRole === 'OPERATOR' && (
                <InsightsPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} />
              )}
              {activeNav === 'insights' && activeRole === 'OWNER' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-violet-950/10 border border-violet-500/20 w-fit">
                    {[
                      { id: 'ceo', label: 'Profit Summary & Advice' },
                      { id: 'analytics', label: 'Deep Analytics' },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setProfitSubTab(t.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-extrabold whitespace-nowrap cursor-pointer transition ${
                          profitSubTab === t.id ? 'bg-violet-600 text-white shadow' : `${theme.textSoft} hover:bg-violet-500/10`
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  {profitSubTab === 'ceo' ? (
                    <div className="space-y-4">
                      <Briefing data={data} theme={theme} go={handleNavigate} />
                      <FactoryCEOPage
                        data={data}
                        theme={theme}
                        activeRole={activeRole}
                        showToast={showToast}
                        onNavigate={handleNavigate}
                        onSaveAction={(action) => factoryStore.saveCEOAction(action)}
                        onSaveSettings={(patch) => factoryStore.updateSettings(patch)}
                      />
                      <details className={`${theme.cardBg} rounded-2xl p-3`}>
                        <summary className={`cursor-pointer text-xs font-black ${theme.textMain}`}>More Owner Tools (Targets, Plans &amp; Record Search)</summary>
                        <div className="mt-3 space-y-4">
                          <FactoryOperationsPanel data={data} theme={theme} showToast={showToast} onSave={(type, row) => factoryStore.saveCEOOperations(type, row)} />
                          <FactoryRecordSearch theme={theme} connected={Boolean(authUser)} />
                        </div>
                      </details>
                    </div>
                  ) : (
                    <InsightsPage data={data} theme={theme} activeRole={activeRole} showToast={showToast} />
                  )}
                </div>
              )}
              {activeNav === 'settings' && activeRole === 'OWNER' && (
                <AccountsPage
                  chooseTheme={chooseTheme}
                  activeThemeKey={activeThemeKey}
                  data={data}
                  theme={theme}
                  activeRole={activeRole}
                  showToast={showToast}
                  controlledSubTab="themes"
                  onOpenUserAdmin={() => setShowUserAdmin(true)}
                />
              )}
            </React.Suspense>
          </div>
        </main>
      </div>

      <PrintBillModal
        bill={currentPreviewBill ? { ...currentPreviewBill, adjustedDue: dueFor(data, currentPreviewBill) } : null}
        settings={data.settings}
        creditNotes={data.creditNotes}
        onClose={() => setPreviewBill(null)}
      />
      <PrintPayslipModal payout={previewPayslip} settings={data.settings} employees={data.employees} onClose={() => setPreviewPayslip(null)} />
      <PrintPassbookModal party={previewPassbookParty} data={data} onClose={() => setPreviewPassbookParty(null)} />
      {showUserAdmin && (
        <UserAdminModal owner={activeRole === 'OWNER'} contractors={data.contractors || []} onClose={() => setShowUserAdmin(false)} showToast={showToast} />
      )}
    </div>
  );
}
