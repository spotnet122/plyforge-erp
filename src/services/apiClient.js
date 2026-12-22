async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok || !data) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const apiClient = {
  health: () => request('/api/health'),
  authStatus: () => request('/api/auth/status'),
  me: () => request('/api/auth/me'),
  setupOwner: (payload) => request('/api/auth/setup', { method: 'POST', body: JSON.stringify(payload) }),
  revision: () => request('/api/factory/version'),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  forgotPassword: (identifier) => request('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ identifier }) }),
  resetPassword: (payload) => request('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),
  changePassword: (payload) => request('/api/auth/change-password', { method: 'POST', body: JSON.stringify(payload) }),
  listUsers: () => request('/api/users'),
  createUser: (payload) => request('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  setUserActive: (id, isActive) => request(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
  updateUser: (id, payload) => request(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  issueResetToken: (id) => request(`/api/users/${id}/reset-token`, { method: 'POST' }),
  getFactoryState: () => request('/api/factory/state'),
  saveFactoryState: (payload, signal) =>
    request('/api/factory/state', { signal, method: 'PUT', body: JSON.stringify({ ...payload, compact: true }) }),
  listBackups: (offset = 0) => request('/api/backups?offset=' + offset),
  exportFactory: () => request('/api/factory/export', { method: 'POST' }),
  createBackup: () => request('/api/backups', { method: 'POST' }),
  restoreBackup: (backupId, expectedVersion) =>
    request('/api/backups/restore', { method: 'POST', body: JSON.stringify({ backupId, expectedVersion }) }),
  getAuditLogs: () => request('/api/audit-logs'),
  submitPublicInquiry: (payload) => request('/api/public/inquiries', { method: 'POST', body: JSON.stringify(payload) }),
};
