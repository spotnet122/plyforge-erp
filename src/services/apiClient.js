function requestMessage(status, message) {
  if (status >= 500) return 'The app is temporarily unavailable. Please try again in a moment.';
  if (message === 'Authentication required.') return 'Please sign in again to continue.';
  if (message === 'Forbidden.') return 'You do not have permission to do that. Ask the Owner for help.';
  if (message === 'Only the operator seat is editable.') return 'You can only change access for the Computer Operator.';
  if (message === 'Owner account is already initialized. Please sign in.')
    return 'An Owner account already exists. Please sign in.';
  if (message === 'Reload the application to use the current save format.')
    return 'An update is available. Keep a copy of your work and reopen the app.';
  if (status === 429) return 'Too many attempts. Please try again later.';
  if (status === 413 || /database row limit/i.test(message)) return 'This entry is too large. Reduce its size and try again.';
  // Keep business validation (quantities, dates, balances) and hide internal diagnostics.
  if (
    typeof message === 'string' &&
    message &&
    !/(?:\bD1(?:_ERROR)?\b|SQLITE_|TypeError|SyntaxError|Unexpected token|Unknown operation|database|^\s*<)/i.test(message)
  ) {
    return message;
  }
  return 'We could not confirm the result. Please check your records and try again.';
}

async function request(path, options = {}) {
  let res, text, data;
  try {
    const { headers: optHeaders, ...restOptions } = options;
    res = await fetch(path, {
      credentials: 'include',
      ...restOptions,
      headers: { 'Content-Type': 'application/json', ...(optHeaders || {}) },
    });
    text = await res.text();
  } catch (error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') {
      throw new Error('This is taking longer than expected. Please try again.');
    }
    throw new Error('Cannot connect. Check your internet connection and try again.');
  }
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok || !data) {
    const err = new Error(requestMessage(res.status, data?.error));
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
  updateUser: (id, payload) => request(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  issueResetToken: (id) => request(`/api/users/${id}/reset-token`, { method: 'POST' }),
  getDashboardBootstrap: () => request('/api/factory/bootstrap'),
  getFactoryState: (known) => {
    const query = known && Number.isSafeInteger(known.version) && Number.isSafeInteger(known.inquiryRevision) && ['owner-v1','operator-v1'].includes(known.stateProjection)
      ? '?' + new URLSearchParams({knownVersion:String(known.version),knownInquiryRevision:String(known.inquiryRevision),knownProjection:known.stateProjection,deltaFormat:'2'})
      : '';
    return request('/api/factory/state' + query);
  },
  searchRecords: (params) => request('/api/factory/records?' + params, { cache: 'no-store' }),
  saveFactoryState: (payload, signal) =>
    request('/api/factory/state', { signal, method: 'PUT', body: JSON.stringify({ ...payload, compact: true, deltaFormat: 2 }) }),
  listBackups: (offset = 0) => request('/api/backups?offset=' + offset),
  exportFactory: () => request('/api/factory/export', { method: 'POST' }),
  createBackup: () => request('/api/backups', { method: 'POST' }),
  restoreBackup: (backupId, expectedVersion) =>
    request('/api/backups/restore', { method: 'POST', body: JSON.stringify({ backupId, expectedVersion }) }),
  getAuditLogs: () => request('/api/audit-logs'),
  submitPublicInquiry: (payload) => request('/api/public/inquiries', { method: 'POST', body: JSON.stringify(payload) }),
};
