import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ERP_PATH, isERPPath } from './utils/erpNavigation.js';
import './index.css';

const App = lazy(() => import('./App.jsx'));
const LandingPage = lazy(() => import('./LandingPage.jsx'));
const openERP = isERPPath(window.location.pathname, window.location.search);
if (openERP) {
  let meta = document.querySelector('meta[name="robots"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'robots';
    document.head.appendChild(meta);
  }
  meta.content = 'noindex, nofollow';
  if (window.location.pathname.replace(/\/+$/, '') !== ERP_PATH) {
    const params = new URLSearchParams(window.location.search);
    params.delete('app');
    const qs = params.toString();
    window.history.replaceState(window.history.state, '', `${ERP_PATH}${qs ? `?${qs}` : ''}${window.location.hash}`);
  }
}
const Page = openERP ? App : LandingPage;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={<div className="min-h-screen bg-[#f3f0e9]" />}>
      <Page />
    </Suspense>
  </StrictMode>
);
