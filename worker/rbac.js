export const ROLES = ['OWNER', 'OPERATOR'];

// Owner exclusively controls User Access, Settings, Backups/Export/Reset,
// Factory CEO, and Full Profit/Margin Analytics.
// Operator handles all day-to-day factory operations; cancellations, voids,
// stock adjustments, and corrections remain reason-required and audited.
export const OWNER_ONLY_COMMANDS = new Set([
  'startEmptyFactory',
  'importBackupJSON',
  'updateSettings',
  'saveCEOAction',
  'saveCEOOperations',
  'saveWorkRate',
  'settlePayrollCorrection',
]);

export const normalizeRole = (role) => (ROLES.includes(role) ? role : null);
export const canManageUsers = (role) => role === 'OWNER';
export const canWriteFactoryState = (role) => ROLES.includes(role);
export const canApproveContractorPayout = canWriteFactoryState;
export const canRunCommand = (role, name) =>
  canWriteFactoryState(role) && (role === 'OWNER' || !OWNER_ONLY_COMMANDS.has(name));

export function filterFactoryStateForUser(state, user) {
  return canWriteFactoryState(user?.role) ? state : null;
}
