import { useCallback, useEffect, useSyncExternalStore } from 'react';

const ROUTES = {
  dashboard: [],
  production: ['po', 'suppliers', 'raw', 'bills'],
  contractor: ['contractors', 'dry', 'receive', 'hisab', 'rework'],
  stock: ['stock', 'history'],
  billing: ['new', 'register', 'khata', 'delivery', 'quotes', 'inquiries'],
  accounts: ['accounts', 'staff', 'ca'],
  ops: [],
  insights: ['radar', 'decisions', 'cash', 'planner', 'analytics'],
  settings: ['access', 'profile', 'themes', 'backups'],
};
const OWNER_ONLY = new Set(['insights', 'settings']);
const OPERATOR_ONLY = new Set(['ops']);
const MODES = ['GST', 'NON_GST', 'QUOTE'];
const STAFF_TABS = ['haziri', 'advance', 'payroll'];
const PERIODS = ['ALL', 'DAILY', 'WEEKLY', 'MONTH', 'CUSTOM'];
const OWN_PARAMS = ['page', 'view', 'detail', 'mode', 'period'];
const eventName = 'ssm-erp-route';
export const ERP_PATH = '/ssmerp';

export function isERPPath(pathname = '', search = '') {
  const clean = String(pathname || '').replace(/\/+$/, '');
  if (clean === ERP_PATH) return true;
  return new URLSearchParams(search).has('app');
}

export function normalizeERPRoute(input = {}, role) {
  const allowed = input.page && Object.hasOwn(ROUTES, input.page)
    && (!OWNER_ONLY.has(input.page) || role === 'OWNER')
    && (!OPERATOR_ONLY.has(input.page) || role === 'OPERATOR');
  const page = allowed ? input.page : 'dashboard';
  const options = ROUTES[page];
  const view = options.includes(input.view) ? input.view : options[0] || '';
  const route = { page, view };
  if (page === 'billing') route.mode = MODES.includes(input.mode) ? input.mode : 'GST';
  if (page === 'accounts' && view === 'staff') route.detail = STAFF_TABS.includes(input.detail) ? input.detail : 'haziri';
  if (page === 'ops') route.period = ['DAILY','WEEKLY'].includes(input.period) ? input.period : 'DAILY';
  if (page === 'insights' && view === 'analytics') route.period = PERIODS.includes(input.period) ? input.period : 'ALL';
  return route;
}
export function readERPRoute(search, role) {
  const params = new URLSearchParams(search);
  return normalizeERPRoute(Object.fromEntries(OWN_PARAMS.map(key => [key, params.get(key)])), role);
}
export function routeSearch(search, input, role, pathname = '') {
  const params = new URLSearchParams(search);
  const onCleanPath = String(pathname || '').replace(/\/+$/, '') === ERP_PATH;
  if (onCleanPath) params.delete('app');
  else if (!params.has('app')) params.set('app', '1');
  for (const k of OWN_PARAMS) params.delete(k);
  for (const [k,v] of Object.entries(normalizeERPRoute(input, role))) if (v) params.set(k,v);
  const qs = params.toString();
  return qs ? '?' + qs : '';
}
export function nextERPRoute(search, patch, role) {
  const current = readERPRoute(search, role);
  return normalizeERPRoute(patch.page && patch.page !== current.page ? patch : {...current, ...patch}, role);
}
const snapshot = () => window.location.search;
const subscribe = notify => {
  window.addEventListener('popstate', notify);
  window.addEventListener(eventName, notify);
  return () => {
    window.removeEventListener('popstate', notify);
    window.removeEventListener(eventName, notify);
  };
};
function writeSearch(search, replace = false) {
  const currentPath = window.location.pathname;
  const targetPath = currentPath.replace(/\/+$/, '') === ERP_PATH || new URLSearchParams(window.location.search).has('app') ? ERP_PATH : currentPath;
  if (currentPath === targetPath && window.location.search === search) return;
  const target = targetPath + search + window.location.hash;
  const state = {...window.history.state, ssmERP: true};
  if (replace) window.history.replaceState(state, '', target);
  else window.history.pushState(state, '', target);
  window.dispatchEvent(new Event(eventName));
}
export function useERPRoute(role) {
  const search = useSyncExternalStore(subscribe, snapshot, () => '');
  const route = readERPRoute(search, role);
  // Initial/default/forbidden deep links replace, rather than create, a history entry.
  useEffect(() => {
    const nextSearch = routeSearch(window.location.search, readERPRoute(window.location.search, role), role, ERP_PATH);
    writeSearch(nextSearch, true);
  }, [role, search]);
  const navigate = useCallback(patch => {
    const currentSearch = window.location.search;
    writeSearch(routeSearch(currentSearch, nextERPRoute(currentSearch, patch, role), role, ERP_PATH));
  }, [role]);
  return [route, navigate];
}
