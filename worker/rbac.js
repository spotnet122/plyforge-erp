export const ROLES = ['OWNER', 'OPERATOR'];

export const OWNER_ONLY_COMMANDS = new Set([
  'startEmptyFactory',
  'importBackupJSON',
  'updateSettings',
  'addExpense',
  'deleteExpense',
  'recordCash',
  'planCash',
  'closePlan',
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
  'payContractor',
  'allocateContractorAdjustment',
  'settlePayroll',
  'correctPaidShift',
  'settlePayrollCorrection',
  'returnPurchase',
  'receiveSupplierRefund',
  'payCustomerRefund',
]);

export const normalizeRole = (role) => (ROLES.includes(role) ? role : null);
export const canManageUsers = (role) => role === 'OWNER';
export const canWriteFactoryState = (role) => ROLES.includes(role);
export const canApproveContractorPayout = (role) => role === 'OWNER';
export const canRunCommand = (role, name) =>
  canWriteFactoryState(role) && (role === 'OWNER' || !OWNER_ONLY_COMMANDS.has(name));

export function filterFactoryStateForUser(state, user) {
  return canWriteFactoryState(user?.role) ? state : null;
}
