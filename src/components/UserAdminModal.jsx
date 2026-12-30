import { activityDetail, entryName } from '../utils/recordMessages.js';
import React, { useEffect, useState } from 'react';
import { apiClient } from '../services/apiClient';

export default function UserAdminModal({ onClose, owner, logsOnly = false }) {
  const [users, setUsers] = useState([]),
    [logs, setLogs] = useState([]),
    [message, notify] = useState(''),
    [busy, setBusy] = useState(true);
  const operator = users.find((u) => u.role === 'OPERATOR' && u.is_active);
  async function reload() {
    const [a, b] = await Promise.all([owner ? apiClient.listUsers() : { users: [] }, apiClient.getAuditLogs()]);
    setUsers(a.users);
    setLogs(b.logs);
  }
  async function run(fn) {
    setBusy(true);
    notify('');
    try {
      if (fn) await fn();
      await reload();
    } catch (e) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    run();
  }, []);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center p-3 bg-black/60">
      <section
        className="w-full max-w-xl overflow-auto max-h-[90dvh] rounded-2xl bg-white text-slate-900 p-5 space-y-4 text-sm"
        role="dialog"
        aria-label={logsOnly ? 'Activity log' : 'Manage access'}
      >
        <button className="float-right font-bold" onClick={onClose}>
          Close ×
        </button>
        <h2 className="text-xl font-bold">{owner ? (logsOnly ? 'Factory activity' : 'Factory access') : 'My activity'}</h2>
        {owner && !logsOnly && <p>One owner · one computer operator. Other accounts cannot sign in. Verify the person before granting access.</p>}
        {message && (
          <p role="status" className="p-3 bg-amber-100 rounded-xl">
            {message}
          </p>
        )}
        {owner && !logsOnly && (
          <fieldset disabled={busy} className="space-y-3">
            {users
              .filter((u) => u.role === 'OWNER' || (u.is_active && u.role === 'OPERATOR') || !operator)
              .map((u) => (
                <div key={u.id} className="border-b pb-2 flex flex-wrap gap-2 items-center">
                  <strong className="grow">
                    {u.name} · {u.phone} <small>{u.role === 'OWNER' ? 'Owner' : operator?.id === u.id ? 'Operator' : 'No access'}</small>
                  </strong>
                  {u.role !== 'OWNER' && (
                    <button
                      className="text-indigo-700 font-bold"
                      onClick={() =>
                        window.confirm((operator ? 'Suspend access for ' : 'Grant full operator access to ') + u.name + '?') &&
                        run(() => apiClient.updateUser(u.id, { role: 'OPERATOR', isActive: !operator }))
                      }
                    >
                      {operator ? 'Suspend' : 'Assign operator'}
                    </button>
                  )}
                  {u.id === operator?.id && (
                    <button
                      className="font-bold"
                      onClick={() =>
                        run(async () => notify('Private reset code · valid 15 min · ' + (await apiClient.issueResetToken(u.id)).resetCode))
                      }
                    >
                      Reset code
                    </button>
                  )}
                </div>
              ))}
            {!operator && (
              <form
                className="grid gap-2 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const formEl = e.currentTarget;
                  const data = Object.fromEntries(new FormData(formEl));
                  run(async () => {
                    await apiClient.createUser({ ...data, role: 'OPERATOR' });
                    formEl.reset();
                  });
                }}
              >
                {['name', 'phone', 'email', 'password'].map((k) => (
                  <input
                    className="min-w-0 rounded-lg border p-2"
                    key={k}
                    required={k !== 'email'}
                    name={k}
                    type={k === 'name' ? 'text' : k === 'phone' ? 'tel' : k}
                    maxLength={k === 'phone' ? 10 : k === 'password' ? 128 : 160}
                    minLength={k === 'password' ? 8 : 1}
                    placeholder={k === 'password' ? 'Temporary password' : k}
                    aria-label={k}
                  />
                ))}
                <button className="bg-emerald-800 text-white rounded-xl p-2">Create operator</button>
              </form>
            )}
          </fieldset>
        )}
        <h3 className="font-bold">Latest activity</h3>
        {logs.length === 0 && <p className="text-xs text-slate-500">No activity recorded yet.</p>}
        {logs.map((row) => (
          <div key={row.id} className="border-t pt-2 text-xs break-words">
            <b>
              {row.user_name} · {entryName(row.action)}
            </b>{' '}
            · {new Date(row.created_at).toLocaleString('en-IN')}
            <p>{activityDetail(row, users)}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
