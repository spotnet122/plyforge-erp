import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, UserPlus, X, History } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { ROLES } from '../../worker/rbac';

export default function UserAdminModal({ contractors = [], onClose, showToast }) {
  const [tab, setTab] = useState('users'); // 'users' | 'audit'
  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [error, setError] = useState('');
  const [resetBanner, setResetBanner] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', email: '', role: 'SALES', contractorId: '', password: '' });

  const load = async () => {
    try {
      const [uRes, aRes] = await Promise.all([apiClient.listUsers(), apiClient.getAuditLogs()]);
      setUsers(uRes.users || []);
      setLogs(aRes.logs || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      await apiClient.createUser(form);
      setForm({ name: '', phone: '', email: '', role: 'SALES', contractorId: '', password: '' });
      showToast('User account created.');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleResetToken = async (user) => {
    try {
      const res = await apiClient.issueResetToken(user.id);
      setResetBanner(`Reset code for ${user.name} (${user.phone}): ${res.resetCode} (valid ${res.expiresInMinutes} min)`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleActive = async (user) => {
    try {
      await apiClient.setUserActive(user.id, !user.is_active);
      showToast(`${user.name} ${user.is_active ? 'deactivated' : 'activated'}.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88dvh] overflow-y-auto rounded-2xl bg-white text-stone-900 p-5 shadow-2xl space-y-4 text-xs">
        <div className="flex items-center justify-between gap-2 border-b border-stone-200 pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-emerald-700" />
            <h3 className="text-sm font-black">Staff Accounts &amp; Activity Log</h3>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setTab('users')} className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${tab === 'users' ? 'bg-stone-900 text-white' : 'bg-stone-100'}`}>Staff ({users.length})</button>
            <button type="button" onClick={() => setTab('audit')} className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${tab === 'audit' ? 'bg-stone-900 text-white' : 'bg-stone-100'}`}><History className="size-3.5" /> Activity Log</button>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-stone-100 cursor-pointer"><X className="size-4" /></button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 text-rose-800 font-semibold">{error}</p>}
        {resetBanner && <p role="status" className="rounded-xl bg-amber-50 border border-amber-300 p-3 text-amber-950 font-mono font-bold select-all">{resetBanner}</p>}

        {tab === 'users' && (
          <div className="space-y-4">
            <form onSubmit={handleCreate} className="rounded-xl bg-stone-50 border border-stone-200 p-3.5 space-y-2.5">
              <div className="font-black flex items-center gap-1.5"><UserPlus className="size-3.5" /> Add Staff / Contractor Login</div>
              <div className="grid gap-2 sm:grid-cols-3">
                <input required className="rounded-lg border border-stone-300 bg-white px-2.5 py-2" placeholder="Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <input required inputMode="numeric" maxLength={10} className="rounded-lg border border-stone-300 bg-white px-2.5 py-2" placeholder="10-digit mobile *" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
                <input type="email" className="rounded-lg border border-stone-300 bg-white px-2.5 py-2" placeholder="Email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <select className="rounded-lg border border-stone-300 bg-white px-2.5 py-2 font-bold" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                  {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                {form.role === 'CONTRACTOR' && (
                  <select required className="rounded-lg border border-stone-300 bg-white px-2.5 py-2" value={form.contractorId} onChange={(e) => setForm({ ...form, contractorId: e.target.value })}>
                    <option value="">Link Contractor *</option>
                    {contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
                <input required type="password" minLength={8} className="rounded-lg border border-stone-300 bg-white px-2.5 py-2" placeholder="Temp Password (8+ chars) *" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </div>
              <button type="submit" className="rounded-lg bg-emerald-700 px-3.5 py-2 font-bold text-white hover:bg-emerald-800 cursor-pointer">Create Account</button>
            </form>

            <div className="divide-y divide-stone-200 border border-stone-200 rounded-xl overflow-hidden">
              {users.map((u) => (
                <div key={u.id} className={`p-3 flex flex-wrap items-center justify-between gap-2 ${!u.is_active ? 'bg-amber-50/70' : ''}`}>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{u.name}</span>
                      <span className="px-2 py-0.5 rounded-full bg-stone-100 font-black text-[10px]">{u.role}</span>
                      {!u.is_active && <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-950 font-black text-[10px]">PENDING / DISABLED</span>}
                    </div>
                    <div className="text-[11px] text-stone-500">{u.phone}{u.email ? ` · ${u.email}` : ''}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {u.role !== 'OWNER' && (
                      <select
                        value={u.role}
                        onChange={async (e) => {
                          try {
                            await apiClient.updateUser(u.id, { role: e.target.value });
                            showToast(`Updated role for ${u.name}`);
                            load();
                          } catch (err) { setError(err.message); }
                        }}
                        className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold"
                        aria-label={`Role for ${u.name}`}
                      >
                        {ROLES.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    )}
                    {u.role === 'CONTRACTOR' && (
                      <select
                        value={u.contractor_id || ''}
                        onChange={async (e) => {
                          try {
                            await apiClient.updateUser(u.id, { contractorId: e.target.value });
                            showToast(`Linked contractor for ${u.name}`);
                            load();
                          } catch (err) { setError(err.message); }
                        }}
                        className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold"
                        aria-label={`Link contractor for ${u.name}`}
                      >
                        <option value="">Link Contractor</option>
                        {contractors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    )}
                    <button type="button" onClick={() => handleResetToken(u)} className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 font-bold flex items-center gap-1 cursor-pointer">
                      <KeyRound className="size-3" /> Reset Code
                    </button>
                    {u.role !== 'OWNER' && (
                      <button type="button" onClick={() => handleToggleActive(u)} className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${u.is_active ? 'bg-stone-200 text-stone-800' : 'bg-emerald-600 text-white'}`}>
                        {u.is_active ? 'Disable' : 'Approve / Enable'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="divide-y divide-stone-200 border border-stone-200 rounded-xl max-h-96 overflow-y-auto">
            {logs.map((l) => (
              <div key={l.id} className="p-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-indigo-700">{l.action}</span>{' '}
                  <span className="font-semibold">{l.user_name} ({l.user_role})</span>
                  {l.summary && <p className="text-[11px] text-stone-500">{l.summary}</p>}
                </div>
                <span className="text-[10px] font-mono text-stone-400 shrink-0">{l.created_at.slice(0, 19).replace('T', ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
