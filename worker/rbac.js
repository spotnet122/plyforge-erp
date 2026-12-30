export const ROLES = ['OWNER', 'OPERATOR'];

// Owner oversees all reports, settings, backups, and sensitive overrides.
// Operator handles all daily factory work, expenses, cash entries, and payouts,
// but cannot delete/void records, alter rates/stock manually, edit settings,
// or touch Factory CEO / backup restore controls.
export const OWNER_ONLY_COMMANDS = new Set([
  'startEmptyFactory',
  'importBackupJSON',
  'updateSettings',
  'deleteExpense',
  'saveCEOAction',
  'saveCEOOperations',
  'saveWorkRate',
  'voidBill',
  'cancelSalesOrder',
  'cancelPurchaseOrder',
  'cancelShipment',
  'cancelChallan',
  'adjustFinishedStock',
  'updateFinishedRate',
  'correctPaidShift',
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
