// Drafts and the activity list use the same descriptions. Keep the original
// operation names in the saved records and in downloadable recovery files.
const entries = {
  updateSettings: 'Factory settings',
  saveBomRecipe: 'Material recipe',
  createPurchaseOrder: 'New purchase order',
  cancelPurchaseOrder: 'Purchase order cancellation',
  addRawMaterial: 'New raw material',
  inwardRawMaterial: 'Material received',
  paySupplier: 'Supplier payment',
  receiveSupplierRefund: 'Supplier refund',
  addSupplier: 'New supplier',
  logProductionBatch: 'Production batch',
  addContractor: 'New contractor',
  recordLotDrying: 'Material drying',
  recordContractPressRun: 'Contractor press run',
  issueContractJob: 'Materials issued to contractor',
  receiveContractJob: 'Goods received from contractor',
  approveContractJob: 'Contractor work approval',
  payContractor: 'Contractor payment',
  recordContractorAdjustment: 'Contractor account adjustment',
  allocateContractorAdjustment: 'Adjustment against contractor job',
  addInquiry: 'New inquiry',
  updateInquiryStatus: 'Inquiry status change',
  classifyRejectedGoods: 'Rejected goods review',
  completeRework: 'Rework completion',
  addFinishedProduct: 'New finished product',
  adjustFinishedStock: 'Stock adjustment',
  updateFinishedRate: 'Product price change',
  addParty: 'New customer',
  receivePartyPayment: 'Customer payment',
  collectBillDue: 'Bill payment',
  createQuotation: 'New quotation',
  convertQuotationToBill: 'Bill from quotation',
  createSalesOrderFromQuote: 'Order from quotation',
  cancelSalesOrder: 'Sales order cancellation',
  convertSalesOrderToBill: 'Bill from sales order',
  createBill: 'New bill',
  createShipment: 'New shipment',
  confirmDelivery: 'Delivery confirmation',
  cancelShipment: 'Shipment cancellation',
  createCreditNoteReturn: 'Sales return',
  payCustomerRefund: 'Customer refund',
  voidBill: 'Bill cancellation',
  addEmployee: 'New staff member',
  markUnmarkedPresent: 'Group attendance',
  setAttendance: 'Attendance',
  recordAdvance: 'Staff advance',
  settlePayroll: 'Salary payment',
  settlePayrollCorrection: 'Salary correction settlement',
  correctPaidShift: 'Attendance correction after payment',
  saveCEOAction: 'Follow-up',
  saveCEOOperations: 'Factory operations',
  addExpense: 'New expense',
  deleteExpense: 'Expense cancellation',
  importBackupJSON: 'Restore from a backup file',
  startEmptyFactory: 'Clear factory records',
  assignWorker: 'Work assignment',
  createChallan: 'New challan',
  cancelChallan: 'Challan return or cancellation',
  returnPurchase: 'Purchase return',
  recordCash: 'Cash entry',
  planCash: 'Planned payment or collection',
  closePlan: 'Payment or collection plan closed',
  resolveCustody: 'Material balance review',
  saveWorkRate: 'Work rate change',
  OWNER_SETUP: 'Owner account created',
  LOGIN: 'Signed in',
  LOGOUT: 'Signed out',
  USER_CREATED: 'New operator',
  USER_UPDATED: 'Operator access changed',
  ADMIN_RESET_TOKEN: 'Password reset code issued',
  RESET_EMAIL: 'Password reset email',
  PASSWORD_CHANGED: 'Password changed',
  JSON_EXPORT: 'Backup download requested',
  CLOUD_BACKUP: 'Online backup saved',
  CLOUD_RESTORE: 'Online backup restored',
};

export function entryName(action) {
  return Object.hasOwn(entries, action) ? entries[action] : 'Factory entry';
}

export function draftDescription(command) {
  const item = command.args?.[0];
  if (command.name === 'importBackupJSON') return entryName(command.name);
  const parts = [entryName(command.name)];
  if (item && typeof item === 'object') {
    const name = item.name || item.partyName || item.empName || item.description;
    if (typeof name === 'string') parts.push(name);
    const amount = item.amount ?? item.netPaid ?? item.grandTotal;
    if (amount != null && Number.isFinite(Number(amount))) parts.push('₹' + Number(amount).toLocaleString('en-IN'));
    if (typeof item.date === 'string') parts.push(item.date);
  }
  return parts.join(' · ');
}

export function activityDetail({ action, summary = '' }, users) {
  if (!summary || !Object.hasOwn(entries, action)) return '';
  if (action === 'RESET_EMAIL') {
    return summary.startsWith('Accepted')
      ? 'Sent for delivery. Check your inbox.'
      : 'Delivery unconfirmed. Ask the Owner for a code.';
  }
  if (action === 'USER_UPDATED') {
    const match = summary.match(/^Updated user (.+): role=\w+, active=(true|false)$/);
    if (!match) return '';
    const user = users.find((u) => String(u.id) === match[1]);
    return [user?.name, match[2] === 'true' ? 'Access granted' : 'Access suspended'].filter(Boolean).join(' · ');
  }
  if (action === 'USER_CREATED') return summary.replace(/^Created OPERATOR user /, '');
  if (action === 'ADMIN_RESET_TOKEN') return summary;
  if (/^[A-Z_]+$/.test(action)) return '';
  // A backup may include the full file in its original command. Never display it.
  if (action === 'importBackupJSON') return '';
  return summary
    .replace(/^v\d+\s*/, '')
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, '')
    .trim();
}

const backupNames = {
  'auto checkpoint': 'Automatic backup',
  'manual cloud backup': 'Manual backup',
  'pre-row-upgrade checkpoint': 'Before app update',
  'before startemptyfactory': 'Before clearing records',
  'before importbackupjson': 'Before restoring a file',
  'before cloud_restore': 'Before restoring an online backup',
};

export function backupName(reason) {
  const key = String(reason).toLowerCase();
  return Object.hasOwn(backupNames, key) ? backupNames[key] : 'Saved backup';
}

export function backupSize(bytes) {
  const kb = Math.ceil(Number(bytes || 0) / 1024);
  return kb < 1024 ? kb + ' KB' : (kb / 1024).toFixed(1) + ' MB';
}
