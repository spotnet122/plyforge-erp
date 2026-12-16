import React, { useState } from 'react';
import { Factory, KeyRound, Lock, ShieldCheck, UserPlus, ArrowRight, WifiOff } from 'lucide-react';
import { apiClient } from '../services/apiClient';

export default function AuthScreen({ initialized, apiAvailable, mustResetUser, onAuthenticated, onContinueOffline }) {
  const [mode, setMode] = useState(
    mustResetUser ? 'force-reset' : initialized ? 'login' : 'setup'
  ); // 'login' | 'setup' | 'forgot' | 'reset' | 'force-reset'
  const [form, setForm] = useState({ name: '', phone: '', email: '', identifier: '', password: '', code: '', newPassword: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const submitSetup = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiClient.setupOwner({
        name: form.name,
        phone: form.phone,
        email: form.email,
        password: form.password,
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await apiClient.login({ identifier: form.identifier, password: form.password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitForgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiClient.forgotPassword(form.identifier);
      setInfo(res.message);
      setMode('reset');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiClient.resetPassword({ code: form.code, newPassword: form.newPassword });
      setInfo(res.message);
      setForm((f) => ({ ...f, password: '', code: '', newPassword: '' }));
      setMode('login');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitForceChange = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiClient.changePassword({ newPassword: form.newPassword });
      onAuthenticated({ ...mustResetUser, mustResetPassword: false });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-dvh bg-[#172e28] text-stone-100 flex items-center justify-center p-4">
      <section className="w-full max-w-md rounded-3xl bg-white text-stone-900 p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-[#183f35] text-[#e8ca87]">
              <Factory className="size-5" />
            </span>
            <div>
              <h1 className="text-lg font-black tracking-tight">SSM Infratech ERP</h1>
              <p className="text-xs text-stone-500">Cloudflare D1 · Role-Based Access</p>
            </div>
          </div>
          <a href="./" className="text-xs font-bold text-[#183f35] hover:underline">← Website</a>
        </div>

        {!apiAvailable && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
            <p className="font-black flex items-center gap-1.5"><WifiOff className="size-4" /> Cloudflare Worker API not connected</p>
            <p className="leading-relaxed">
              Run <code className="bg-amber-100 px-1 rounded">npm run cf:dev</code> or deploy with Wrangler to enable multi-user D1 login. You can still open a clean local factory workspace below.
            </p>
            <button type="button" onClick={onContinueOffline} className="w-full rounded-xl bg-amber-800 py-2 font-bold text-white hover:bg-amber-900 cursor-pointer">
              Open Clean Local Workspace
            </button>
          </div>
        )}

        {apiAvailable && (
          <>
            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{error}</p>}
            {info && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{info}</p>}

            {mode === 'setup' && (
              <form onSubmit={submitSetup} className="space-y-3 text-xs">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-900">
                  <p className="font-black flex items-center gap-1.5"><UserPlus className="size-4" /> First-Time Owner Setup</p>
                  <p className="mt-0.5 text-[11px]">Create the primary Owner account. Demo data is disabled — your factory starts clean.</p>
                </div>
                <input required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Owner Full Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <input required inputMode="numeric" maxLength={10} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="10-Digit Mobile *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                <input type="email" className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Email (optional, for password reset)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <input required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Password (min 8 chars) *" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white hover:bg-[#10251f] flex items-center justify-center gap-1.5 cursor-pointer">
                  <ShieldCheck className="size-4" /> {busy ? 'Creating...' : 'Create Owner & Enter ERP'}
                </button>
              </form>
            )}

            {mode === 'login' && (
              <form onSubmit={submitLogin} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-stone-600 mb-1">Mobile Number or Email</label>
                  <input required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="10-digit mobile or email" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
                </div>
                <div>
                  <label className="block font-bold text-stone-600 mb-1">Password</label>
                  <input required type="password" className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="••••••••" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </div>
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white hover:bg-[#10251f] flex items-center justify-center gap-1.5 cursor-pointer">
                  <Lock className="size-4" /> {busy ? 'Signing in...' : 'Sign In'} <ArrowRight className="size-4" />
                </button>
                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <button type="button" onClick={() => { setError(''); setMode('forgot'); }} className="font-bold text-[#183f35] hover:underline cursor-pointer">Forgot password?</button>
                  <button type="button" onClick={() => { setError(''); setMode('reset'); }} className="font-bold text-stone-600 hover:underline cursor-pointer">Have a reset code?</button>
                </div>
              </form>
            )}

            {mode === 'forgot' && (
              <form onSubmit={submitForgot} className="space-y-3 text-xs">
                <p className="text-stone-600">Enter your registered mobile or email. If email is configured, a 15-minute reset code will be sent — or ask the Owner for a reset code.</p>
                <input required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Mobile or Email" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white cursor-pointer">{busy ? 'Sending...' : 'Request Reset Code'}</button>
                <button type="button" onClick={() => setMode('login')} className="w-full text-center font-bold text-stone-600 hover:underline cursor-pointer">← Back to Sign In</button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={submitReset} className="space-y-3 text-xs">
                <input required className="w-full rounded-xl border border-stone-300 px-3 py-2.5 font-mono" placeholder="15-min Reset Code *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
                <input required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="New Password (min 8 chars) *" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white flex items-center justify-center gap-1.5 cursor-pointer">
                  <KeyRound className="size-4" /> {busy ? 'Updating...' : 'Set New Password'}
                </button>
                <button type="button" onClick={() => setMode('login')} className="w-full text-center font-bold text-stone-600 hover:underline cursor-pointer">← Back to Sign In</button>
              </form>
            )}

            {mode === 'force-reset' && (
              <form onSubmit={submitForceChange} className="space-y-3 text-xs">
                <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900 font-semibold">
                  Welcome {mustResetUser?.name}. Please set a new private password before continuing.
                </p>
                <input required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="New Password (min 8 chars) *" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white cursor-pointer">{busy ? 'Saving...' : 'Update Password & Enter'}</button>
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
