export const ROLES = ['OWNER', 'OPERATOR'];
export const normalizeRole = (role) => (ROLES.includes(role) ? role : null);
export const canManageUsers = (role) => role === 'OWNER';
export const canWriteFactoryState = (role) => ROLES.includes(role);
export const canApproveContractorPayout = canWriteFactoryState;
export function filterFactoryStateForUser(state, user) {
  return canWriteFactoryState(user?.role) ? state : null;
}
