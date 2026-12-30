import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, UserPlus, ArrowRight, ArrowLeft, WifiOff } from 'lucide-react';
import { apiClient } from '../services/apiClient';



export default function AuthScreen({ initialized, apiAvailable, mustResetUser, onAuthenticated, onSignOut }) {
  const [mode, setMode] = useState(
    mustResetUser ? 'force-reset' : initialized ? 'login' : 'setup'
  ); // 'login' | 'setup' | 'forgot' | 'reset' | 'force-reset'
  const [form, setForm] = useState({ name: '', phone: '', email: '', setupKey: '', identifier: '', password: '', code: '', newPassword: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mustResetUser) {
      setError('');
      setInfo('');
      setForm((f) => ({ ...f, password: '', newPassword: '' }));
      setMode('force-reset');
    } else {
      setMode((prev) => (prev === 'force-reset' ? (initialized ? 'login' : 'setup') : prev));
    }
  }, [mustResetUser, initialized]);

  const submitSetup = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await apiClient.setupOwner({
        name: form.name,
        phone: form.phone,
        email: form.email,
        setupKey: form.setupKey,
        password: form.password,
      });
      if (res.user) {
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



  return (
    <main className="min-h-dvh bg-[#172e28] text-stone-100 flex items-center justify-center p-4">
      <section className="w-full max-w-md rounded-3xl bg-white text-stone-900 p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}ssm-logo.png`}
              alt="SSM Infratech logo"
              className="size-11 shrink-0 rounded-xl shadow-sm"
            />
            <div>
              <h1 className="text-lg font-black tracking-tight">SSM Infratech</h1>
              <p className="text-xs text-stone-500">Owner &amp; Computer Operator</p>
            </div>
          </div>
          <a href="./" className="text-xs font-bold text-[#183f35] hover:underline"><ArrowLeft aria-hidden="true" className="inline-block size-3.5 align-middle" /> Website</a>
        </div>

        {!apiAvailable && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2">
            <p className="font-black flex items-center gap-1.5"><WifiOff className="size-4" /> Cannot connect to SSM Infratech</p>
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


            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{error}</p>}
            {info && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{info}</p>}

            {mode === 'setup' && (
              <form onSubmit={submitSetup} className="space-y-3 text-xs">
                <p className="font-bold">First owner setup · enter your private setup key</p>
                <input aria-label="Setup key" className="w-full rounded-xl border p-3" required type="password" placeholder="Setup key" autoComplete="off" onChange={e=>setForm({...form,setupKey:e.target.value})}/>
                <input aria-label="Full Name *" required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Full Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <input aria-label="Mobile number" required inputMode="numeric" maxLength={10} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="10-Digit Mobile *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                <input aria-label="Email (optional, for password reset)" type="email" className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Email (optional, for password reset)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />

                <input aria-label="Password (min 8 chars) *" required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Password (min 8 chars) *" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white hover:bg-[#10251f] flex items-center justify-center gap-1.5 cursor-pointer">
                  {busy ? 'Saving…' : 'Create owner account'}
                </button>
              </form>
            )}

            {mode === 'login' && (
              <form onSubmit={submitLogin} className="space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-stone-600 mb-1">Mobile Number or Email</label>
                  <input aria-label="Mobile Number or Email" required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="10-digit mobile or email" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
                </div>
                <div>
                  <label className="block font-bold text-stone-600 mb-1">Password</label>
                  <input aria-label="Password" required type="password" className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="••••••••" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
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
                <p className="text-stone-600">Enter your registered mobile number or email. Check your email for a code valid for 15 minutes. Operators can also ask the Owner for a code.</p>
                <input aria-label="Mobile or Email" required className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="Mobile or Email" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white cursor-pointer">{busy ? 'Sending...' : 'Request Reset Code'}</button>
                <button type="button" onClick={() => setMode('login')} className="w-full text-center font-bold text-stone-600 hover:underline cursor-pointer"><ArrowLeft aria-hidden="true" className="inline-block size-3.5 align-middle" /> Back to Sign In</button>
              </form>
            )}

            {mode === 'reset' && (
              <form onSubmit={submitReset} className="space-y-3 text-xs">
                <input aria-label="Reset code" required className="w-full rounded-xl border border-stone-300 px-3 py-2.5 font-mono" placeholder="15-min Reset Code *" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
                <input aria-label="New Password (min 8 chars) *" required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="New Password (min 8 chars) *" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white flex items-center justify-center gap-1.5 cursor-pointer">
                  <KeyRound className="size-4" /> {busy ? 'Updating...' : 'Set New Password'}
                </button>
                <button type="button" onClick={() => setMode('login')} className="w-full text-center font-bold text-stone-600 hover:underline cursor-pointer"><ArrowLeft aria-hidden="true" className="inline-block size-3.5 align-middle" /> Back to Sign In</button>
              </form>
            )}

            {mode === 'force-reset' && (
              <form onSubmit={submitForceChange} className="space-y-3 text-xs">
                <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-amber-900 font-semibold">
                  Welcome {mustResetUser?.name}. Please set a new private password before continuing.
                </p>
                <input aria-label="New Password (min 8 chars) *" required type="password" minLength={8} className="w-full rounded-xl border border-stone-300 px-3 py-2.5" placeholder="New Password (min 8 chars) *" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
                <button disabled={busy} className="w-full rounded-xl bg-[#183f35] py-2.5 font-black text-white cursor-pointer">{busy ? 'Saving...' : 'Update Password & Enter'}</button>
                {onSignOut && (
                  <button type="button" onClick={onSignOut} className="w-full text-center font-bold text-stone-600 hover:underline cursor-pointer">
                    <ArrowLeft aria-hidden="true" className="inline-block size-3.5 align-middle" /> Sign out / Switch account
                  </button>
                )}
              </form>
            )}
          </>
        )}
      </section>
    </main>
  );
}
