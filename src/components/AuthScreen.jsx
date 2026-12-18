import React, { useState } from 'react';
import { Factory, KeyRound, Lock, ShieldCheck, UserPlus, ArrowRight, WifiOff } from 'lucide-react';
import { apiClient } from '../services/apiClient';

const SIGNUP_ROLES = [
  { id: 'SALES', label: 'Sales & Billing' },
  { id: 'PURCHASE', label: 'Purchase & Suppliers' },
  { id: 'STORE', label: 'Store & Godown' },
  { id: 'PRODUCTION', label: 'Production & Press' },
  { id: 'QUALITY', label: 'Quality Control' },
  { id: 'ACCOUNTS', label: 'Accounts' },
  { id: 'HR', label: 'HR & Haziri' },
  { id: 'CONTRACTOR', label: 'Contractor (Job-Work)' },
];

export default function AuthScreen({ initialized, apiAvailable, mustResetUser, onAuthenticated }) {
  const [mode, setMode] = useState(
    mustResetUser ? 'force-reset' : initialized ? 'login' : 'signup'
  ); // 'login' | 'signup' | 'forgot' | 'reset' | 'force-reset'
  const [form, setForm] = useState({ name: '', phone: '', email: '', role: 'SALES', identifier: '', password: '', code: '', newPassword: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const submitSignup = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await apiClient.signup({
        name: form.name,
        phone: form.phone,
        email: form.email,
        role: initialized ? form.role : 'OWNER',
        password: form.password,
      });
      if (res.pendingApproval) {
        setInfo(res.message);
        setForm((f) => ({ ...f, identifier: f.phone, password: '' }));
        setMode('login');
      } else if (res.user) {
        onAuthenticated(res.user);
      }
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

  const showAuthTabs = mode === 'login' || mode === 'signup';

  return (
    <main className="min-h-dvh bg-[#172e28] text-stone-100 flex items-center justify-center p-4">
      <section className="w-full max-w-md rounded-3xl bg-white text-stone-900 p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-[#183f35] text-[#e8ca87]">
              <Factory className="size-5" />
            </span>
            <div>
              <h1 className="text-lg font-black tracking-tight">SSM Infratech</h1>
              <p className="text-xs text-stone-500">Factory Operations Portal</p>
            </div>
          </div>
          <a href="./" className="text-xs font-bold text-[#183f35] hover:underline">← Website</a>
        </div>

        {!apiAvailable && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
            <p className="font-black flex items-center gap-1.5"><WifiOff className="size-4" /> Unable to reach factory server</p>
            <p className="leading-relaxed">
              Please check your internet connection and try again.
            </p>
            <button type="button" onClick={() => window.location.reload()} className="w-full rounded-xl bg-amber-800 py-2 font-bold text-white hover:bg-amber-900 cursor-pointer">
              Retry Connection
            </button>
          </div>
        )}

        {apiAvailable && (
          <>
            {showAuthTabs && (
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => { setError(''); setMode('login'); }}
                  className={`rounded-lg py-2 flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    mode === 'login' ? 'bg-[#183f35] text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <Lock className="size-3.5" /> Sign In
                </button>
                <button
                  type="button"
                  onClick={() => { setError(''); setMode('signup'); }}
                  className={`rounded-lg py-2 flex items-center justify-center gap-1.5 cursor-pointer transition ${
                    mode === 'signup' ? 'bg-[#183f35] text-white shadow-xs' : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  <UserPlus className="size-3.5" /> Sign Up
                </button>
              </div>
            )}

            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{error}</p>}
            {info && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{info}</p>}

            {mode === 'signup' && (
              <form onSubmit={submitSignup} className="space-y-3 text-xs">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-900">
                  <p className="font-black flex items-center gap-1.5">
                    <UserPlus className="size-4" /> {initialized ? 'Staff / Contractor Sign Up' : 'First-Time Owner Setup'}
                  </p>
                  <p className="mt-0.5 text-[11px]">
                    {initialized
                      ? 'Submit your registration. Access starts once the Owner approves your account.'
                      : 'Create the primary Owner account to initialize your factory workspace.'}
                  </p>
                </div>
                <input required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Full Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <input required inputMode="numeric" maxLength={10} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="10-Digit Mobile *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                <input type="email" className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Email (optional, for password reset)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                {initialized && (
                  <div>
                    <label className="block font-bold text-stone-600 mb-1">Department / Role</label>
                    <select className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 font-semibold" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                      {SIGNUP_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                  </div>
                )}
                <input required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Password (min 8 chars) *" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white hover:bg-[#10251f] flex items-center justify-center gap-1.5 cursor-pointer">
                  <ShieldCheck className="size-4" /> {busy ? 'Submitting...' : initialized ? 'Create Staff Account' : 'Create Owner Account'}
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
