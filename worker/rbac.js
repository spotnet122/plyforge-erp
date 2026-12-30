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
  'saveBomRecipe',
  'saveWorkRate',
  'settlePayrollCorrection',
]);

export const normalizeRole = (role) => (ROLES.includes(role) ? role : null);
export const canManageUsers = (role) => role === 'OWNER';
export const canWriteFactoryState = (role) => ROLES.includes(role);
export const canApproveContractorPayout = canWriteFactoryState;
export const canRunCommand = (role, name) =>
  canWriteFactoryState(role) && (role === 'OWNER' || !OWNER_ONLY_COMMANDS.has(name));

// Explicit collection boundary: new top-level registers are private until reviewed.
// Operator commands still execute against the authoritative, unprojected state.
const OPERATOR_COLLECTIONS = new Set([
  'rawMaterials', 'purchaseOrders', 'supplierPayments', 'inquiries', 'contractors',
  'contractJobs', 'contractorPayments', 'contractorAdvances', 'qualityDispositions',
  'finishedProducts', 'stockAdjustments', 'productionBatches', 'productionLogs',
  'bomRecipes', 'suppliers', 'purchaseBills', 'parties', 'quotations',
  'salesOrders', 'bills', 'invoiceNumberHistory', 'quoteNumberHistory',
  'creditNoteNumberHistory', 'shipments', 'creditNotes', 'partyPayments',
  'customerRefunds', 'employees', 'attendance', 'advances', 'salaryPayouts',
  'expenses', 'assignments', 'cashEntries', 'workRates', 'cashPlan',
  'challans', 'purchaseReturns',
]);

// Invoice identity, counters, and contractor mode are required by Operator
// purchase, production, billing, payroll and correction workflows.
const OPERATOR_SETTINGS = new Set([
  'factoryName', 'shortTag', 'gstin', 'stateCode', 'address', 'phone', 'email',
  'bankName', 'accountNo', 'ifsc', 'invoiceTerms', 'gstPrefix', 'nonGstPrefix',
  'quotePrefix', 'cnPrefix', 'nextGstNum', 'nextNonGstNum', 'nextQuoteNum',
  'nextCnNum', 'defaultGstRate', 'hsnCode', 'activeTheme', 'trackContractorInternals',
]);

// These are derived or owner-exclusive cost/margin fields rather than actual
// purchase, sales, labour, freight, or contractor rates the operator must use.
// Match throughout nested records, not just the SKU or invoice master.
const PRIVATE_FIELDS = new Set([
  'prodcostpersqft', 'unitcostatsale', 'stockrestorevalue', 'stockrestorebasis',
  'totalbatchcost', 'costpersheet', 'overheadpersheet', 'rawcost',
  'lossunitcost', 'losscost', 'valuationvariance', 'costcoverage',
  'estimatedcost', 'actualproductioncost', 'productioncost', 'productioncostpersqft',
  'cost', 'totalcost', 'actualcost', 'fullcost', 'costperunit', 'totalproductioncost',
  'inventoryvalue', 'godownvalue', 'stockvalue', 'internalcost', 'productioncostpersheet',
  'cogs', 'costofgoodssold', 'landedcost', 'stockvaluation', 'inventoryvaluation',
  'godownvaluation', 'erpvaluation', 'estimatedgrossmargin', 'estimatedmargin',
  'marginpct', 'targetmarginpct', 'estimatedprofit', 'profitpersheet',
  'totalprofit', 'margin', 'profit', 'grossprofit', 'netprofit',
  'ceoactions', 'ceoshiftplans', 'ceofuellogs', 'owneronly', 'ownerdata',
  'owneranalytics', 'profitanalytics', 'marginanalytics', '__proto__',
  'constructor', 'prototype',
]);

// Recipes are Owner-managed. Preserve only material usage quantities for
// existing production records, never arbitrary new costing fields from legacy backups.
const RECIPE_FIELDS = new Set(['corePerSheet', 'facePerSheet', 'glueKgPerSheet']);
function safeRecipe(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([key, child]) =>
      RECIPE_FIELDS.has(key) && (typeof child === 'number' || typeof child === 'string')))
    : {};
}

const canonicalKey = (key) => key.toLowerCase().replace(/[^a-z0-9]/g, '');
function safeOperationalValue(value) {
  if (Array.isArray(value)) return value.map(safeOperationalValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => {
      const k = canonicalKey(key);
      return key !== '__proto__' && !PRIVATE_FIELDS.has(k) && !/^(?:ceo|owneronly|profit|margin)/.test(k);
    })
    .map(([key, child]) => [key, key === 'recipe' ? safeRecipe(child) : safeOperationalValue(child)]));
}

export function filterFactoryStateForUser(state, user) {
  if (user?.role === 'OWNER') return state;
  if (user?.role !== 'OPERATOR' || !state || typeof state !== 'object') return null;
  const projected = Object.fromEntries(Object.entries(state)
    .filter(([key]) => OPERATOR_COLLECTIONS.has(key))
    .map(([key, value]) => [key, safeOperationalValue(value)]));
  projected.bomRecipes = Object.fromEntries(Object.entries(state.bomRecipes || {})
    .filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key))
    .map(([key, value]) => [key, safeRecipe(value)]));
  projected.settings = {
    ...safeOperationalValue(Object.fromEntries(Object.entries(state.settings || {})
      .filter(([key]) => OPERATOR_SETTINGS.has(key)))),
    activeRole: 'OPERATOR',
  };
  // Empty, shape-compatible registers keep the shared store parser and UI
  // operable without exposing any CEO action, remarks, planning or fuel log.
  projected.ceoActions = [];
  projected.ceoShiftPlans = [];
  projected.ceoFuelLogs = [];
  return projected;
}
