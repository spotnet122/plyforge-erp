import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const App = lazy(() => import('./App.jsx'));
const LandingPage = lazy(() => import('./LandingPage.jsx'));
const Page = new URLSearchParams(window.location.search).has('app') ? App : LandingPage;

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={<div className="min-h-screen bg-[#f3f0e9]" />}>
      <Page />
    </Suspense>
  </StrictMode>
);
