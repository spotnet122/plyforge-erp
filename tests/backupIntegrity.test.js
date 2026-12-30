import test from 'node:test';
import assert from 'node:assert/strict';
import { FactoryStore } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { makeEnv, client } from './localD1.js';

const fixture = () => {
  const store = new FactoryStore(null,{emptyOnInit:true});
  store.addFinishedProduct({ name: 'Test door', grade: 'DOOR', doorType: 'Flush', sheetStock: 20, sqftPerSheet: 21, sizeId: '7x3' });
  const party = store.addParty({name:'Test buyer',phone:'9876543210'});
  const bill = store.createBill({billType:'GST',partyId:party.id,items:[{ productId:store.data.finishedProducts[0].id,qty:2,ratePerSqFt:100 }]});
  assert.equal(bill.grandTotal,4956);
  return store;
};
const attacks = [
  ['positive stock mismatch', s=>s.finishedProducts[0].sheetStock+=100],
  ['positive customer debt mismatch', s=>s.parties[0].balance+=1000],
  ['negative stock', s=>s.finishedProducts[0].sheetStock=-321],
  ['negative party debt',s=>s.parties[0].balance=-999],
  ['₹1 corrupted invoice',s=>s.bills[0].grandTotal=1],
  ['line total forgery',s=>s.bills[0].items[0].taxable=1],
  ['fraudulent paid amount',s=>s.bills[0].paidAmount=9000],
  ['malformed number',s=>s.rawMaterials.push({id:'x',stockQty:'100'})],
  ['duplicate stock id',s=>s.finishedProducts.push({...s.finishedProducts[0]})],
  ['duplicate invoice number',s=>s.bills.push({...s.bills[0],id:'another-id'})],
  ['malformed invoice item',s=>s.bills[0].items=[null]],
  ['nested reserved key',s=>s.bills[0].items[0]=JSON.parse('{"__proto__":{"polluted":true}}')],
];
test('owner JSON import rejects independently corrupted stock, finance, duplicates and types without any state/version change', async()=>{
  const env=makeEnv(), owner=client(env);
  try {
    assert.equal((await owner('auth/setup',{name:'Test owner',phone:'9876543201',password:'GoodPassword#1',setupKey:env.SETUP_TOKEN})).status,201);
    const origin=fixture().exportBackupJSON();
    const apply=(expectedVersion,raw)=>owner('factory/state',{expectedVersion,command:{name:'importBackupJSON',args:[raw],id:crypto.randomUUID()}},'PUT');
    const first=await apply(1,origin);
    assert.equal(first.status,200,first.error);
    const baseline=await owner('factory/state');
    for (const [label,mutate] of attacks) {
      const corrupt=JSON.parse(origin); mutate(corrupt);
      const result=await apply(baseline.version,JSON.stringify(corrupt));
      assert.equal(result.status,400,label+': '+result.error);
      const current=await owner('factory/state');
      assert.equal(current.version,baseline.version,label);
      assert.deepEqual(current.state,baseline.state,label);
    }
    const restored=await apply(baseline.version,origin);
    assert.equal(restored.status,200,restored.error);
    assert.equal(restored.state.bills[0].grandTotal,4956);
  } finally {env.sql.close();}
});
test('valid legacy demo and current credit note plus negative supplier refund balance restore intact',()=>{
  const store=fixture(), bill=store.data.bills[0];
  store.createCreditNoteReturn({origBillId:bill.id,returnQtyByProduct:{[bill.items[0].productId]:1}});
  store.addRawMaterial({name:'Test raw',unit:'sheet'});
  store.addSupplier({name:'Test supplier',phone:'9111111111'});
  const receipt=store.inwardRawMaterial({id:store.data.rawMaterials[0].id,supplierId:store.data.suppliers[0].id,addQty:10,unitCost:100,paidNow:1000});
  store.returnPurchase({purchaseId:receipt.id,quantity:2,reason:'Wrong material'});
  assert.equal(store.data.suppliers[0].payableBalance,-200);
  store.receiveSupplierRefund({returnId:store.data.purchaseReturns[0].id,amount:50,mode:'Bank'});
  assert.equal(store.data.suppliers[0].payableBalance,-150);
  const backup=store.exportBackupJSON(), restored=new FactoryStore(null,{emptyOnInit:true});
  restored.importBackupJSON(backup);
  assert.deepEqual(restored.data,JSON.parse(backup));
  for (const mutate of [
    s=>s.creditNotes[0].grandTotal=1,
    s=>s.creditNotes[0].items[0].qty=100,
    s=>s.creditNotes[0].refundPaid=100,
  ]) {
    const corrupted=JSON.parse(backup); mutate(corrupted);
    assert.throws(()=>restored.importBackupJSON(JSON.stringify(corrupted)),/Invalid backup integrity/);
    assert.deepEqual(restored.data,JSON.parse(backup));
  }
  const legacy=new FactoryStore(null,{emptyOnInit:true});
  legacy.importBackupJSON(JSON.stringify(SEED_FACTORY_DATA));
  assert.equal(legacy.data.bills[0].grandTotal,SEED_FACTORY_DATA.bills[0].grandTotal);
});
