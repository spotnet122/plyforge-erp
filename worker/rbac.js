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
      salaryPayouts: [],
      expenses: [],
    };
  }

  // Non-owner staff roles receive only the operational slices needed for their role.
  const copy = { ...state, settings: { ...state.settings, activeRole: role } };
  if (!['OWNER', 'SALES', 'ACCOUNTS'].includes(role)) {
    copy.bills = [];
    copy.quotations = [];
    copy.salesOrders = [];
    copy.creditNotes = [];
    copy.partyPayments = [];
    copy.customerRefunds = [];
    copy.inquiries = [];
  }
  if (!['OWNER', 'HR', 'ACCOUNTS'].includes(role)) {
    copy.employees = [];
    copy.attendance = {};
    copy.salaryPayouts = [];
  }
  if (!['OWNER', 'ACCOUNTS'].includes(role)) {
    copy.expenses = [];
  }
  if (!['OWNER', 'PURCHASE', 'ACCOUNTS', 'STORE'].includes(role)) {
    copy.suppliers = [];
    copy.purchaseOrders = [];
    copy.purchaseBills = [];
    copy.supplierPayments = [];
  }
  return copy;
}
