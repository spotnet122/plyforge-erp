export const ROLES = [
  'OWNER',
  'PURCHASE',
  'STORE',
  'PRODUCTION',
  'QUALITY',
  'SALES',
  'ACCOUNTS',
  'HR',
  'CONTRACTOR',
];

const LEGACY_ROLE_MAP = {
  ACCOUNTANT: 'ACCOUNTS',
  MUNIM: 'PRODUCTION',
};

const ALL_STATE_KEYS = [
  'settings',
  'suppliers',
  'rawMaterials',
  'purchaseOrders',
  'supplierPayments',
  'purchaseBills',
  'contractors',
  'contractJobs',
  'contractorPayments',
  'contractorAdvances',
  'qualityDispositions',
  'finishedProducts',
  'stockAdjustments',
  'productionBatches',
  'productionLogs',
  'bomRecipes',
  'parties',
  'inquiries',
  'quotations',
  'salesOrders',
  'bills',
  'shipments',
  'creditNotes',
  'partyPayments',
  'customerRefunds',
  'employees',
  'attendance',
  'advances',
  'salaryPayouts',
  'expenses',
  'ceoActions',
  'ceoShiftPlans',
  'ceoFuelLogs',
];

const ROLE_WRITE_KEYS = {
  OWNER: new Set(ALL_STATE_KEYS),
  PURCHASE: new Set(['rawMaterials', 'purchaseOrders', 'suppliers', 'purchaseBills', 'supplierPayments']),
  STORE: new Set(['rawMaterials', 'purchaseOrders', 'purchaseBills', 'finishedProducts', 'stockAdjustments', 'bills', 'shipments']),
  PRODUCTION: new Set(['rawMaterials', 'finishedProducts', 'productionBatches', 'productionLogs', 'bomRecipes', 'contractJobs', 'contractors']),
  QUALITY: new Set(['finishedProducts', 'contractJobs', 'qualityDispositions']),
  SALES: new Set(['parties', 'inquiries', 'quotations', 'salesOrders', 'bills', 'creditNotes', 'partyPayments', 'shipments', 'finishedProducts']),
  ACCOUNTS: new Set([
    'bills', 'parties', 'partyPayments', 'customerRefunds', 'creditNotes',
    'suppliers', 'purchaseBills', 'supplierPayments',
    'contractors', 'contractorPayments', 'contractorAdvances', 'contractJobs',
    'expenses', 'employees', 'advances', 'salaryPayouts',
  ]),
  HR: new Set(['employees', 'attendance', 'advances']),
  CONTRACTOR: new Set(),
};

export function normalizeRole(role) {
  const upper = String(role || '').trim().toUpperCase();
  const mapped = LEGACY_ROLE_MAP[upper] || upper;
  return ROLES.includes(mapped) ? mapped : null;
}

export function canWriteFactoryState(role) {
  const r = normalizeRole(role);
  return Boolean(r && r !== 'CONTRACTOR');
}

export function canManageUsers(role) {
  return normalizeRole(role) === 'OWNER';
}

export function canApproveContractorPayout(role) {
  const r = normalizeRole(role);
  return r === 'OWNER' || r === 'ACCOUNTS';
}

/**
 * Merges incoming client state with authoritative D1 state using strict server-side
 * role write permissions so staff saves never overwrite hidden slices or bypass approvals.
 */
export function mergeAuthorizedState(currentState, incomingState, user) {
  const role = normalizeRole(user?.role);
  if (!role || !canWriteFactoryState(role)) {
    throw new Error('You do not have permission to modify factory records.');
  }
  const allowed = ROLE_WRITE_KEYS[role] || new Set();
  if (role === 'OWNER') {
    return incomingState;
  }

  const next = structuredClone(currentState);
  for (const key of ALL_STATE_KEYS) {
    if (!allowed.has(key)) continue;
    if (incomingState[key] === undefined) continue;

    // Preserve financial payment approvals on contractor jobs if role cannot approve payouts.
    if (key === 'contractJobs' && !canApproveContractorPayout(role)) {
      const prevById = new Map((currentState.contractJobs || []).map((j) => [j.id, j]));
      next.contractJobs = (incomingState.contractJobs || []).map((job) => {
        const prev = prevById.get(job.id);
        if (!prev) return { ...job, paidAmount: 0 };
        const status = prev.status === 'SETTLED' ? 'SETTLED' : job.status === 'SETTLED' ? prev.status : job.status;
        return { ...job, paidAmount: prev.paidAmount || 0, status };
      });
      continue;
    }

    next[key] = incomingState[key];
  }
  return next;
}

export function filterFactoryStateForUser(state, user) {
  const role = normalizeRole(user?.role);
  if (!role || !state) return null;
  if (role === 'OWNER') return state;

  if (role === 'CONTRACTOR') {
    const cid = user.contractorId || '';
    const myJobs = (state.contractJobs || []).filter((j) => j.contractorId === cid);
    const myJobIds = new Set(myJobs.map((j) => j.id));
    return {
      settings: {
        factoryName: state.settings?.factoryName || 'SSM Infratech',
        shortTag: state.settings?.shortTag || '',
        activeTheme: state.settings?.activeTheme || 'teak',
        activeRole: 'CONTRACTOR',
      },
      rawMaterials: [],
      purchaseOrders: [],
      supplierPayments: [],
      inquiries: [],
      contractors: (state.contractors || []).filter((c) => c.id === cid),
      contractJobs: myJobs,
      contractorPayments: (state.contractorPayments || []).filter((p) => p.contractorId === cid),
      contractorAdvances: (state.contractorAdvances || []).filter((a) => a.contractorId === cid),
      qualityDispositions: (state.qualityDispositions || []).filter((q) => myJobIds.has(q.jobId)),
      finishedProducts: [],
      stockAdjustments: [],
      productionBatches: [],
      productionLogs: [],
      bomRecipes: {},
      suppliers: [],
      purchaseBills: [],
      parties: [],
      quotations: [],
      salesOrders: [],
      bills: [],
      shipments: [],
      creditNotes: [],
      partyPayments: [],
      customerRefunds: [],
      employees: [],
      attendance: {},
      advances: [],
      salaryPayouts: [],
      expenses: [],
    };
  }

  const copy = {
    ...state,
    settings: {
      ...state.settings,
      activeRole: role,
      // Mask sensitive bank details for operational roles outside Owner/Accounts
      ...(role !== 'ACCOUNTS' ? { bankName: '', accountNo: '', ifsc: '' } : {}),
    },
  };
  if (!['SALES', 'ACCOUNTS', 'STORE'].includes(role)) {
    copy.bills = [];
    copy.shipments = [];
  }
  if (!['SALES', 'ACCOUNTS'].includes(role)) {
    copy.quotations = [];
    copy.salesOrders = [];
    copy.creditNotes = [];
    copy.partyPayments = [];
    copy.customerRefunds = [];
    copy.inquiries = [];
    copy.parties = [];
  }
  if (!['HR', 'ACCOUNTS', 'PRODUCTION'].includes(role)) {
    copy.employees = [];
    copy.attendance = {};
    copy.advances = [];
  }
  if (!['HR', 'ACCOUNTS'].includes(role)) {
    copy.salaryPayouts = [];
  }
  if (role !== 'ACCOUNTS') {
    copy.expenses = [];
  }
  if (!['PURCHASE', 'ACCOUNTS', 'STORE'].includes(role)) {
    copy.suppliers = [];
    copy.purchaseOrders = [];
    copy.purchaseBills = [];
    copy.supplierPayments = [];
  }
  delete copy.ceoActions;
  delete copy.ceoShiftPlans;
  delete copy.ceoFuelLogs;
  return copy;
}
