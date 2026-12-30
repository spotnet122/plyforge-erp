import test from 'node:test';
import assert from 'node:assert/strict';
import { canRunCommand, filterFactoryStateForUser } from '../worker/rbac.js';
import { FactoryStore } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';

const operator = (state) => filterFactoryStateForUser(state, { role: 'OPERATOR' });
const owner = (state) => filterFactoryStateForUser(state, { role: 'OWNER' });

test('operator receives operational state, not private or unknown owner collections and nested valuations', () => {
  const source = structuredClone(SEED_FACTORY_DATA);
  Object.assign(source, {
    futurePrivateRegister: [{ note: 'PRIVATE_FUTURE' }],
    ceoActions: [{ note: 'PRIVATE_ACTION' }],
    ceoShiftPlans: [{ note: 'PRIVATE_SHIFT' }],
    ceoFuelLogs: [{ note: 'PRIVATE_FUEL' }],
  });
  Object.assign(source.settings, { ceoTargetMarginPct: 27, futureSecret: 'PRIVATE_SETTINGS', trackContractorInternals: true });
  source.finishedProducts[0].prodCostPerSqFt = 1234567;
  source.bills[0].items[0].unitCostAtSale = 1234567;
  source.creditNotes = [{ items: [{ qty: 2, stockRestoreValue: 1234567, stockRestoreBasis: 'PRIVATE_BASIS' }] }];
  source.purchaseBills[0].drying = { dryQty: 9, lossQty: 2, lossUnitCost: 1234567, lossCost: 1234567 };
  source.productionBatches[0].recipe = { corePerSheet: 2, overheadPerSheet: 1234567 };
  source.contractJobs[0].rawCost = 1234567;
  source.productionBatches[0].future = { margin_pct: 1234567, profitPerSheet: 1234567, ownerOnly: 'PRIVATE_NESTED' };
  const before = structuredClone(source);
  const view = operator(source);
  assert.deepEqual(owner(source), before);
  assert.deepEqual(source, before);
  assert.equal(view.settings.activeRole, 'OPERATOR');
  assert.equal(view.settings.trackContractorInternals, true);
  assert.equal(view.settings.gstPrefix, source.settings.gstPrefix);
  assert.equal(view.rawMaterials[0].avgCost, source.rawMaterials[0].avgCost);
  assert.equal(view.finishedProducts[0].ratePerSqFt, source.finishedProducts[0].ratePerSqFt);
  assert.equal(view.contractJobs[0].materials[0].unitCost, source.contractJobs[0].materials[0].unitCost);
  assert.equal(view.purchaseBills[0].drying.dryQty, 9);
  assert.equal(view.productionBatches[0].recipe.corePerSheet, 2);
  assert.equal(view.creditNotes[0].items[0].qty, 2);
  assert.equal(view.bills[0].grandTotal, source.bills[0].grandTotal);
  assert.deepEqual(view.employees, source.employees);
  assert.deepEqual(view.ceoActions, []);
  assert.deepEqual(view.ceoShiftPlans, []);
  assert.deepEqual(view.ceoFuelLogs, []);
  assert.equal(view.futurePrivateRegister, undefined);
  assert.doesNotMatch(JSON.stringify(view), /1234567|PRIVATE_/);
  assert.deepEqual(operator(view), view);
  assert.equal(filterFactoryStateForUser(source, {role: 'ADMIN'}), null);
  assert.equal(canRunCommand('OPERATOR', 'saveBomRecipe'), false);
  assert.equal(canRunCommand('OWNER', 'saveBomRecipe'), true);
});

test('projected state supports billing, returns and rework without private cost rates', () => {
  const full = new FactoryStore(null);
  const client = new FactoryStore(null);
  full.applyRemoteState(structuredClone(SEED_FACTORY_DATA), 1);
  client.applyRemoteState(operator(full.getState()), 1);
  const [sku] = full.getState().finishedProducts;
  const [customer] = full.getState().parties;
  const [raw] = full.getState().rawMaterials;
  const [contractor] = full.getState().contractors;
  const invoice = {
    billType: 'GST', partyId: customer.id, partyName: customer.name,
    items: [{ productId: sku.id, qty: 3, ratePerSqFt: 100 }],
    paidAmount: 0,
  };
  const runPair = (name, argsFull, argsClient = argsFull) => {
    assert.equal(canRunCommand('OPERATOR', name), true);
    const real = full[name](...argsFull);
    const optimistic = client[name](...argsClient);
    assert.deepEqual(full.getState().finishedProducts.map(x => x.sheetStock), client.getState().finishedProducts.map(x => x.sheetStock));
    assert.deepEqual(full.getState().rawMaterials.map(x => x.stockQty), client.getState().rawMaterials.map(x => x.stockQty));
    return [real, optimistic];
  };
  const [realInvoice, localInvoice] = runPair('createBill', [invoice]);
  assert.equal(realInvoice.grandTotal, localInvoice.grandTotal);
  assert.equal(realInvoice.items[0].unitCostAtSale, sku.prodCostPerSqFt);
  const [realCredit, localCredit] = runPair('createCreditNoteReturn',
    [{ origBillId: realInvoice.id, returnQtyByProduct: { [sku.id]: 1 } }],
    [{ origBillId: localInvoice.id, returnQtyByProduct: { [sku.id]: 1 } }]);
  assert.equal(realCredit.grandTotal, localCredit.grandTotal);
  assert.ok(realCredit.items[0].stockRestoreValue > 0);
  assert.equal(operator(full.getState()).creditNotes[0].items[0].stockRestoreValue, undefined);
  const [realJob, localJob] = runPair('issueContractJob', [{ contractorId: contractor.id, materials: [{ rawId: raw.id, qty: 10 }] }]);
  const receipt = id => ({ jobId: id, outputs: [{ productId: sku.id, goodQty: 4, rejectedQty: 1 }], rawReturns: [{ rawId: raw.id, qty: 2 }], rawWaste: [{ rawId: raw.id, qty: 1 }] });
  runPair('receiveContractJob', [receipt(realJob.id)], [receipt(localJob.id)]);
  const [approved, localApproved] = runPair('approveContractJob', [realJob.id], [localJob.id]);
  assert.equal(approved.charge, localApproved.charge);
  const classify = jobId => ({ jobId, productId: sku.id, qty: 1, outcome: 'REWORK', reason: 'Edge damage' });
  const [disposition, localDisposition] = runPair('classifyRejectedGoods', [classify(realJob.id)], [classify(localJob.id)]);
  const complete = dispositionId => ({ dispositionId, recoveredQty: 1, scrapQty: 0, additionalCost: 100 });
  runPair('completeRework', [complete(disposition.id)], [complete(localDisposition.id)]);
  assert.ok(full.getState().finishedProducts[0].prodCostPerSqFt > 0);
  assert.equal(operator(full.getState()).finishedProducts[0].prodCostPerSqFt, undefined);
});

test('Worker GET, full, compact delta and duplicate receipts never leak owner data', async () => {
  const { makeEnv, client } = await import('./localD1.js');
  const { applyDelta } = await import('../src/utils/stateDelta.js');
  const env = makeEnv(), admin = client(env), op = client(env);
  assert.equal((await admin('auth/setup', { name: 'Fixture Owner', phone: '9000000001', password: 'OwnerPassword#1', setupKey: env.SETUP_TOKEN })).status, 201);
  const user = await admin('users', { name: 'Fixture Operator', phone: '9000000002', password: 'TempPassword#1', role: 'OPERATOR' });
  assert.equal(user.status, 201);
  assert.equal((await op('auth/login',{ identifier: '9000000002', password: 'TempPassword#1' })).status, 200);
  assert.equal((await op('auth/change-password', { newPassword: 'OperatorPassword#1' })).status, 200);
  const data = structuredClone(SEED_FACTORY_DATA);
  data.finishedProducts[0].prodCostPerSqFt = 1234567;
  data.ceoActions = [{ id:'private', title:'PRIVATE_ACTION' }];
  data.settings.ceoTargetMarginPct = 27;
  data.bomRecipes[data.finishedProducts[0].id].genericPrivateCost = 1234567;
  env.sql.prepare("UPDATE factory_state SET data_json=? WHERE id='main'").run(JSON.stringify(data));
  const noSecrets = body => {
    assert.equal(body.status, 200,body.error);
    assert.doesNotMatch(JSON.stringify(body),/prodCostPerSqFt|unitCostAtSale|stockRestoreValue|1234567|PRIVATE_ACTION|genericPrivateCost|ceoTargetMarginPct/);
  };
  const start = await op('factory/state');
  noSecrets(start);
  const costOverride = await op('factory/state', {expectedVersion:start.version, command:{id:crypto.randomUUID(),name:'addFinishedProduct',args:[{name:'Unapproved cost fixture',prodCostPerSqFt:17}]}},'PUT');
  assert.equal(costOverride.status,403);
  assert.equal((await op('factory/state')).version,start.version);
  const product = data.finishedProducts[0], party = data.parties[0];
  const cmd = { id:crypto.randomUUID(), name:'createBill', args:[{billType:'GST',partyId:party.id,items:[{productId:product.id,qty:1,ratePerSqFt:100}],paidAmount:0}] };
  const body = {command:cmd, expectedVersion:start.version};
  const created = await op('factory/state',body,'PUT');
  noSecrets(created);
  const duplicate = await op('factory/state',body,'PUT');
  noSecrets(duplicate);
  assert.equal(duplicate.version,created.version);
  const fresh = await op('factory/state');
  noSecrets(fresh);
  const returnCommand = {id:crypto.randomUUID(),name:'createCreditNoteReturn',args:[{origBillId:fresh.state.bills[0].id,returnQtyByProduct:{[product.id]:1}}]};
  const compactBody = { command:returnCommand,expectedVersion:fresh.version,compact:true,stateProjection:fresh.stateProjection,inquiryRevision:fresh.inquiryRevision };
  const compact = await op('factory/state',compactBody,'PUT');
  noSecrets(compact);
  assert.ok(compact.delta);
  assert.equal(compact.baseVersion,fresh.version);
  const updated = applyDelta(fresh.state,compact.delta);
  assert.deepEqual(updated,(await op('factory/state')).state);
  const compactDuplicate = await op('factory/state',compactBody,'PUT');
  noSecrets(compactDuplicate);
  assert.equal(compactDuplicate.reload,true);
  const ownerView = await admin('factory/state');
  assert.equal(ownerView.state.finishedProducts[0].prodCostPerSqFt,1234567);
  assert.equal(ownerView.state.bills[0].items[0].unitCostAtSale,1234567);
  assert.equal(ownerView.state.ceoActions[0].title,'PRIVATE_ACTION');
  assert.equal((await op('factory/export',{},'POST')).status,403);
});
