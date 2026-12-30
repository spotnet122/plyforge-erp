import { createEmptyFactoryData } from './data/emptyFactoryData.js';
import { readERPRoute, useERPRoute } from './utils/erpNavigation.js';
import { draftDescription } from './utils/recordMessages.js';
import { todayISO } from './utils/plywoodMath.js';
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
  ShieldCheck,
  Truck,
  BarChart3,
  LogOut,
  UserCog,
  Settings,
  BookOpen,
} from 'lucide-react';
import { factoryStore, FactoryStorageError } from './services/factoryStore';
import { apiClient } from './services/apiClient';
import AuthScreen from './components/AuthScreen';
import UserAdminModal from './components/UserAdminModal';
import { ERP_THEMES } from './utils/themes';
import { AppModal, ModalTrigger, TabBar } from './components/ErpUI.jsx';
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
const OperatorGuideContent = lazyPage(() => import('./components/OperatorGuide'));

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard, dot: 'bg-amber-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'production', label: 'Purchase & Raw', icon: Factory, dot: 'bg-emerald-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'contractor', label: 'Contractors', icon: Truck, dot: 'bg-orange-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'stock', label: 'Godown Stock', icon: Layers, dot: 'bg-blue-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'billing', label: 'Sales & Bills', icon: Receipt, dot: 'bg-indigo-400', roles: ['OWNER', 'OPERATOR'] },
  { id: 'accounts', label: 'Accounts & Staff', icon: Coins, dot: 'bg-rose-400', roles: ['OWNER', 'OPERATOR'] },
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
  const sessionEpoch = React.useRef(0);
  const fullLoad = React.useRef(null);
  const [bootstrap,setBootstrap] = useState(null);
  const [data, setData] = useState(() => factoryStore.getState());
  const [error, setError] = useState('');
  const [authState, setAuthState] = useState({ loading: true, apiAvailable: false, initialized: false, user: null, offlineMode: false });

  function hasPendingDrafts(user) {
    try { return Object.keys(localStorage).some(k=>k.startsWith('plyforge.pending.'+user.id+'.')); }
    catch { return true; } // preserve existing recovery path if storage is unavailable
  }
  function applyFullRemote(remote,user,epoch) {
    if(sessionEpoch.current!==epoch)return false;
    if(!remote.state || !Number.isSafeInteger(remote.version)) throw Error('Could not open factory records.');
    disconnect.current?.();
    factoryStore.remoteInquiryRevision = Number(remote.inquiryRevision || 0);
    factoryStore.remoteStateProjection = remote.stateProjection || '';
    factoryStore.applyRemoteState(remote.state,remote.version);
    disconnect.current = connect(user,setSync,remote);
    setData(factoryStore.getState());
    setBootstrap(null);
    return true;
  }
  const loadRemoteForUser = async (user) => {
    const epoch = ++sessionEpoch.current;
    disconnect.current?.();
    disconnect.current=null;
    fullLoad.current=null;
    setSync(null);
    // Dashboard is read-only. Load its compact server summary first; only
    // hydrate the transaction workspace when the route needs it.
    if(readERPRoute(window.location.search,user.role).page==='dashboard' && !hasPendingDrafts(user)) {
      try {
        const view=await apiClient.getDashboardBootstrap();
        if(sessionEpoch.current!==epoch)return;
        if(!view.dashboard || !view.settings || !Number.isSafeInteger(view.version)) throw Error('Dashboard is unavailable.');
        const empty=createEmptyFactoryData();
        setData({...empty,settings:{...empty.settings,...view.settings}});
        setBootstrap(view);
        setAuthState(prev=>({...prev,loading:false,user}));
        return;
      } catch { /* Older worker or temporary summary failure: use normal full load. */ }
    }
    const remote=await apiClient.getFactoryState();
    if(applyFullRemote(remote,user,epoch))setAuthState(prev=>({...prev,loading:false,user}));
  };
  const loadWorkspace = async () => {
    if(disconnect.current)return true;
    if(fullLoad.current)return fullLoad.current;
    const epoch=sessionEpoch.current,user=authState.user;
    if(!user)return false;
    const promise=(async()=>applyFullRemote(await apiClient.getFactoryState(),user,epoch))();
    fullLoad.current=promise;
    try{return await promise;}
    finally{if(fullLoad.current===promise)fullLoad.current=null;}
  };
  const refreshWorkspace = async () => {
    if(disconnect.current)return disconnect.current.refresh();
    if(fullLoad.current)return fullLoad.current;
    const epoch=sessionEpoch.current;
    const view=await apiClient.getDashboardBootstrap();
    if(epoch!==sessionEpoch.current || disconnect.current || fullLoad.current)return false;
    if(!view.dashboard || !view.settings)throw Error('Could not refresh dashboard.');
    const empty=createEmptyFactoryData();
    setData({...empty,settings:{...empty.settings,...view.settings}});
    setBootstrap(view);
    return true;
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Session and setup status are independent reads; overlap their
        // network round-trips rather than serializing login startup.
        const [statusResult, meResult] = await Promise.allSettled([apiClient.authStatus(),apiClient.me()]);
        if (cancelled) return;
        if (statusResult.status !== 'fulfilled') throw statusResult.reason;
        const status = statusResult.value;
        try {
          if (meResult.status !== 'fulfilled') throw meResult.reason;
          const me = meResult.value;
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
      sessionEpoch.current++;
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
        <div role="alert" className="no-print fixed top-3 inset-x-4 z-[120] mx-auto max-w-lg rounded-xl bg-red-950 text-white px-4 py-3 shadow-2xl border border-white/15 text-xs font-semibold flex items-center justify-between gap-3">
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
            bootstrap={bootstrap}
            onLoadWorkspace={loadWorkspace}
            onRefresh={refreshWorkspace}
            onLogout={async () => {
              try {
                await apiClient.logout();
              } catch {
                setError('Sign out was not confirmed. Reconnect and retry.');
                return;
              }
              sessionEpoch.current++;
              disconnect.current?.();
              disconnect.current=null;
              fullLoad.current=null;
              factoryStore.data = null;
              setBootstrap(null);
              setData(null);
              setAuthState((prev) => ({ ...prev, user: null }));
            }}
          />
        </ErpErrorBoundary>
      </div>
    </>
  );
}

function FactoryApp({ data, authUser, onLogout, onRefresh, onLoadWorkspace, bootstrap, saving }) {
  const activeRole = authUser?.role || 'OPERATOR';
  const [route, navigate] = useERPRoute(activeRole);
  const activeNav = route.page;
  const [workspaceError,setWorkspaceError]=useState('');
  const [workspaceLoading,setWorkspaceLoading]=useState(false);
  const needsWorkspace=Boolean(bootstrap && activeNav!=='dashboard');
  const openWorkspace=async()=>{
    setWorkspaceError('');
    setWorkspaceLoading(true);
    try{await onLoadWorkspace();}
    catch(e){setWorkspaceError(e.message||'Could not open records. Try again.');}
    finally{setWorkspaceLoading(false);}
  };
  useEffect(()=>{
    if(needsWorkspace)openWorkspace();
  },[needsWorkspace]);
  const [showGuide, setShowGuide] = useState(false);
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    let live = true, checking = false;
    async function check() {
      if (document.hidden || checking) return;
      checking = true;
      try {
        const r = await apiClient.revision();
        const version=bootstrap?.version??factoryStore.remoteVersion;
        const enquiry=bootstrap?.inquiryRevision??factoryStore.remoteInquiryRevision;
        if (live) setNewer(r.version > version || Number(r.inquiryRevision || 0) > Number(enquiry || 0));
      } catch (e) {
        if (live && e.status === 401) location.reload();
      } finally { checking = false; }
    }
    const id = setInterval(check, 45000);
    window.addEventListener('focus', check);
    return () => {
      live = false;
      clearInterval(id);
      window.removeEventListener('focus', check);
    };
  }, [bootstrap?.version,bootstrap?.inquiryRevision]);
  const [showUserAdmin, setShowUserAdmin] = useState(false);
  const accountsSubTab = activeNav === 'accounts' ? route.view : 'accounts';
  const profitSubTab = activeNav === 'insights' ? route.view : 'radar';
  const setAccountsSubTab = view => navigate({view});
  const setProfitSubTab = view => navigate({view});
  const [caMonth, setCaMonth] = useState(() => todayISO().slice(0, 7));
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
  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(activeRole));

  const handleNavigate = (navId) => {
    const mapped =
      navId === 'dispatch' ? { page: 'billing', view: 'delivery' }
      : navId === 'workforce' ? { page: 'accounts', view: 'staff' }
      : navId === 'ceo' ? { page: activeRole === 'OWNER' ? 'insights' : 'dashboard', view: 'radar' }
      : { page: navId };
    if (visibleNav.some((n) => n.id === mapped.page)) {
      navigate(mapped);
      setMobileMenuOpen(false);
    }
  };

  const handleStartBill = (mode) => {
    navigate({ page: 'billing', view: 'new', mode });
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    const closeOverlay = () => {
      setMobileMenuOpen(false);
      setShowUserAdmin(false);
      setShowGuide(false);
      setPreviewBill(null);
      setPreviewPayslip(null);
      setPreviewPassbookParty(null);
    };
    window.addEventListener('popstate', closeOverlay);
    return () => window.removeEventListener('popstate', closeOverlay);
  }, []);

  return (
    <div className={`print-shell h-dvh max-h-dvh w-full overflow-hidden flex ${theme.canvasBg} transition-colors duration-200`}>
      {!saving && toast && (
        <div
          role={toast.error ? 'alert' : 'status'}
          className={
            'no-print fixed top-3 left-1/2 -translate-x-1/2 z-[120] max-w-[92vw] sm:max-w-md text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-white/15 text-xs sm:text-sm font-semibold flex gap-3 items-center ' +
            (toast.error ? 'bg-rose-800' : 'bg-emerald-900')
          }
        >
          <span className="break-words">
            {toast.error ? 'Check entry · ' : ''}
            {toast.msg}
          </span>
          <button type="button" className="px-1.5 py-0.5 rounded-lg hover:bg-white/15 cursor-pointer" aria-label="Dismiss message" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}

      {mobileMenuOpen && <div onClick={() => setMobileMenuOpen(false)} className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden" />}

      {/* Strictly Fixed Left Sidebar — scrollable nav, pinned footer (zero overlap) */}
      <aside
        className={`no-print fixed lg:static top-0 left-0 z-50 h-dvh w-60 shrink-0 flex flex-col overflow-hidden transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${theme.sidebarBg} border-r ${theme.sidebarBorder}`}
      >
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          <div className="relative">
            <button aria-label="Close" type="button" onClick={() => setMobileMenuOpen(false)} className="lg:hidden absolute top-0 right-0 p-1 rounded-lg bg-white/10 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center justify-center gap-2.5 pl-1 pr-6 lg:pr-1 pt-0.5">
              <img
                src={`${import.meta.env.BASE_URL}ssm-logo.png`}
                alt="SSM Infratech logo"
                className="w-10 h-10 rounded-2xl shrink-0 shadow-md ring-2 ring-white/15"
              />
              <div className="min-w-0 text-left">
                <div
                  className={`font-black tracking-tight leading-snug break-words ${
                    (data.settings.factoryName || 'SSM Infratech').length > 22
                      ? 'text-[11px]'
                      : (data.settings.factoryName || 'SSM Infratech').length > 14
                        ? 'text-[13px]'
                        : 'text-sm'
                  }`}
                >
                  {data.settings.factoryName || 'SSM Infratech'}
                </div>
                <div className="text-[10px] opacity-70 tracking-wide">Factory Management</div>
              </div>
            </div>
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
                  className={`w-full px-3 py-1.5 rounded-xl text-xs flex items-center justify-between transition cursor-pointer ${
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

          <div className="p-2.5 rounded-xl bg-white/10 border border-white/15 text-[10px] shadow-inner">
            <div className="flex items-center justify-between gap-2">
              <span className="font-black text-amber-300 inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                Live Factory Portal
              </span>
              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 font-bold text-[9px] uppercase">Synced</span>
            </div>
          </div>
        </div>

        <div className="shrink-0 p-3 border-t border-white/10 bg-black/10 space-y-2 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setShowGuide(true);
              setMobileMenuOpen(false);
            }}
            className="w-full px-3 py-1.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-300/30 text-amber-200 text-xs font-extrabold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span>Operator Guide · गाइड</span>
          </button>
          <div className="flex items-center gap-1.5 min-w-0 pt-1 border-t border-white/10">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="font-extrabold truncate leading-tight min-w-0">{authUser.name}</span>
            <span className="ml-auto px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/25 text-[9px] font-black uppercase tracking-wider shrink-0">
              {authUser.role}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowUserAdmin('logs');
                setMobileMenuOpen(false);
              }}
              className="flex-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <UserCog className="w-3 h-3" /> Log
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex-1 py-1.5 px-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3 h-3" /> Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Independent Scrollable Content (no redundant topbar on desktop) */}
      <div className="no-print flex-1 min-w-0 h-dvh flex flex-col overflow-hidden">
        <div className={`no-print lg:hidden flex-none z-30 px-3 py-2 flex items-center justify-between gap-2 ${theme.topbarBg}`}>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="p-1.5 rounded-xl bg-amber-500/15 text-amber-600 cursor-pointer shrink-0 inline-flex items-center gap-1.5 text-xs font-extrabold"
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" /> Menu
          </button>
          <span className="font-black text-xs truncate">{data.settings.factoryName || 'SSM Infratech'}</span>
        </div>

        <main className="no-print flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 w-full">
          <div className="w-full min-w-0">
            <React.Suspense fallback={<p className="p-4 text-sm text-stone-600">Loading...</p>}>
              {newer && (
                <div className="mb-3 text-xs rounded-xl bg-amber-100 text-amber-950 p-3">
                  New entries are available. Finish your current form before refreshing.{' '}
                  <button className="font-bold underline" disabled={saving} onClick={async () => {
                    try {
                      if (await onRefresh()) {setNewer(false);showToast('Latest records refreshed');}
                    } catch (e) {showToast(e.message || 'Could not refresh records. Try again.', true);}
                  }}>
                    Refresh records
                  </button>
                </div>
              )}
              {activeNav === 'dashboard' && (
                <div className="space-y-4">
                  {activeRole === 'OWNER' && <Briefing data={data} summary={bootstrap?.briefing} theme={theme} go={handleNavigate} compact />}
                  <DashboardPage data={data} summary={bootstrap?.dashboard} theme={theme} activeRole={activeRole} onNavigate={handleNavigate} onStartBill={handleStartBill} />
                </div>
              )}
              {needsWorkspace && <div className="p-4 text-sm rounded-xl border border-current/15" role={workspaceError?'alert':'status'}>
                {workspaceError || 'Opening factory records…'}
                {workspaceError && <button type="button" className="ml-2 font-bold underline" disabled={workspaceLoading} onClick={openWorkspace}>Retry</button>}
              </div>}
              {!bootstrap && <>
              {activeNav === 'production' && <ProductionPage controlledTab={route.view} onTabChange={view => navigate({view})} data={data} theme={theme} activeRole={activeRole} showToast={showToast} />}
              {activeNav === 'contractor' && <ContractorPage controlledTab={route.view} onTabChange={view => navigate({view})} data={data} theme={theme} activeRole={activeRole} showToast={showToast} />}
              {activeNav === 'stock' && <StockPage controlledTab={route.view} onTabChange={view => navigate({view})} data={data} theme={theme} activeRole={activeRole} showToast={showToast} />}
              {activeNav === 'billing' && (
                <BillingPage
                  data={data}
                  theme={theme}
                  activeRole={activeRole}
                  initialBillType={route.mode || 'GST'}
                  initialSubTab={route.view}
                  onNavigationChange={navigate}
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
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                    <TabBar
                      theme={theme}
                      active={accountsSubTab}
                      onChange={setAccountsSubTab}
                      accentCls="bg-amber-500 text-zinc-950 shadow-sm"
                      items={[
                        { id: 'accounts', label: 'Expenses' },
                        { id: 'staff', label: 'Staff & Haziri' },
                      ]}
                    />
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {accountsSubTab === 'ca' && (
                        <label className={`flex items-center gap-2 text-xs font-bold shrink-0 ${theme.textSoft}`}>
                          <span>Month</span>
                          <input
                            aria-label="Register month"
                            type="month"
                            max={todayISO().slice(0, 7)}
                            value={caMonth}
                            onChange={(e) => setCaMonth(e.target.value || todayISO().slice(0, 7))}
                            className={`${theme.inputBg} px-2.5 py-1.5 rounded-xl font-mono text-xs`}
                          />
                        </label>
                      )}
                      <div className={`p-1 rounded-xl ${theme.subtleBg}`}>
                        <button
                          type="button"
                          onClick={() => setAccountsSubTab('ca')}
                          className={`px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition ${
                            accountsSubTab === 'ca' ? 'bg-amber-500 text-zinc-950 shadow-sm' : `${theme.textSoft} hover:bg-black/5`
                          }`}
                        >
                          CA Export
                        </button>
                      </div>
                    </div>
                  </div>
                  {accountsSubTab === 'staff' ? (
                    <WorkforcePage controlledTab={route.detail} onTabChange={detail => navigate({detail})} data={data} theme={theme} activeRole={activeRole} onPreviewPayslip={setPreviewPayslip} showToast={showToast} />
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
                        controlledMonth={caMonth}
                        onMonthChange={setCaMonth}
                      />
                    </>
                  )}
                </div>
              )}
              {activeNav === 'ops' && activeRole === 'OPERATOR' && (
                <InsightsPage controlledPeriod={route.period} onPeriodChange={period => navigate({period})} data={data} theme={theme} activeRole={activeRole} showToast={showToast} />
              )}
              {activeNav === 'insights' && activeRole === 'OWNER' && (
                <div className="space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                    <h2 className={`text-base sm:text-lg font-black leading-tight shrink-0 ${theme.textMain}`}>Profit &amp; Advice</h2>
                    <TabBar
                      theme={theme}
                      active={profitSubTab === 'ceo' ? 'radar' : profitSubTab}
                      onChange={setProfitSubTab}
                      accentCls="bg-violet-600 text-white shadow-sm"
                      items={[
                        { id: 'radar', label: 'Growth Radar' },
                        { id: 'decisions', label: 'Decisions & Actions' },
                        { id: 'cash', label: 'Cash vs Margin' },
                        { id: 'planner', label: 'Capacity Planner' },
                        { id: 'analytics', label: 'Deep Analytics' },
                      ]}
                    />
                  </div>
                  {profitSubTab !== 'analytics' ? (
                    <div className="space-y-4">
                      {(profitSubTab === 'radar' || profitSubTab === 'ceo') && <Briefing data={data} theme={theme} go={handleNavigate} />}
                      <FactoryCEOPage
                        data={data}
                        theme={theme}
                        activeRole={activeRole}
                        showToast={showToast}
                        onNavigate={handleNavigate}
                        onSaveAction={(action) => factoryStore.saveCEOAction(action)}
                        onSaveSettings={(patch) => factoryStore.updateSettings(patch)}
                        controlledTab={profitSubTab === 'ceo' ? 'radar' : profitSubTab}
                        hideHeader
                        footerRight={
                          <ModalTrigger
                            theme={theme}
                            label="More Owner Tools (Targets, Plans & Record Search)"
                            title="Owner Tools — Targets, Plans & Record Search"
                            maxWidth="max-w-4xl"
                            buttonCls={`${theme.cardBg} ${theme.textMain} px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer hover:shadow-md transition whitespace-nowrap`}
                          >
                            <div className="space-y-4">
                              <FactoryOperationsPanel data={data} theme={theme} showToast={showToast} onSave={(type, row) => factoryStore.saveCEOOperations(type, row)} />
                              <FactoryRecordSearch theme={theme} connected={Boolean(authUser)} />
                            </div>
                          </ModalTrigger>
                        }
                      />
                    </div>
                  ) : (
                    <InsightsPage controlledPeriod={route.period} onPeriodChange={period => navigate({period})} data={data} theme={theme} activeRole={activeRole} showToast={showToast} />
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
                  controlledSettingsTab={route.view}
                  onSettingsTabChange={view => navigate({view})}
                  onOpenUserAdmin={() => setShowUserAdmin(true)}
                  onLogout={onLogout}
                />
              )}
              </>}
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
        <UserAdminModal owner={activeRole === 'OWNER'} logsOnly={showUserAdmin === 'logs'} contractors={data.contractors || []} onClose={() => setShowUserAdmin(false)} showToast={showToast} />
      )}
      {showGuide && (
        <AppModal
          open={showGuide}
          onClose={() => setShowGuide(false)}
          title="Operator Guide (English + हिन्दी)"
          subtitle="Complete step-by-step factory guide matched to the latest build."
          theme={theme}
          maxWidth="max-w-5xl"
        >
          <React.Suspense fallback={<p className="p-4 text-xs">Loading guide...</p>}>
            <OperatorGuideContent theme={theme} showToast={showToast} />
          </React.Suspense>
        </AppModal>
      )}
    </div>
  );
}
