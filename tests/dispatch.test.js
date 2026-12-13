import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';
import { SEED_FACTORY_DATA } from '../src/data/seedFactoryData.js';
import { dispatchLines } from '../src/utils/dispatch.js';
import { todayISO } from '../src/utils/plywoodMath.js';

test('dispatch quantities, delivery proof and returns stay linked to the bill', () => {
  const store = new FactoryStore();
  const productId = store.getState().finishedProducts[0].id;
  const bill = store.createBill({
    billType: 'NON_GST', partyId: 'pt1', partyName: 'Demo buyer', date: todayISO(),
    items: [{ productId, name: 'Demo plywood', qty: 5, sqftPerSheet: 32, ratePerSqFt: 10 }],
    grandTotal: 1600, paidAmount: 0,
  });
  const create = (qty) => store.createShipment({ billId: bill.id, date: todayISO(),
    vehicleNo: 'UP-32-1234', transporter: 'Demo Transport', items: [{ productId, qty }] });
  const shipment = create(3);
  assert.equal(dispatchLines(store.getState().bills[0], store.getState().creditNotes)[0].available, 2);
  assert.throws(() => create(3), /exceeds/);
  assert.throws(() => store.createCreditNoteReturn({ origBillId: bill.id, returnQtyByProduct: { [productId]: 1 } }), /exceeds/);
  assert.throws(() => store.voidBill(bill.id), /Cancel open/);
  store.confirmDelivery({ billId: bill.id, shipmentId: shipment.id, date: todayISO(), receivedBy: 'Demo receiver' });
  const note = store.createCreditNoteReturn({ origBillId: bill.id, returnQtyByProduct: { [productId]: 2 } });
  assert.equal(note.fromTrackedDelivery, true);
  assert.equal(dispatchLines(store.getState().bills[0], store.getState().creditNotes)[0].returnable, 1);
  assert.throws(() => store.cancelShipment({ billId: bill.id, shipmentId: shipment.id, reason: 'Mistake' }), /undelivered/);
});

test('cancelled dispatch releases billed quantity for a replacement load', () => {
  const store = new FactoryStore();
  const bill = store.getState().bills.find((item) => item.id === 'b-102');
  store.cancelShipment({ billId: bill.id, shipmentId: 'demo-dsp-transit', reason: 'Vehicle breakdown' });
  const line = dispatchLines(store.getState().bills.find((item) => item.id === bill.id), store.getState().creditNotes)[0];
  assert.equal(line.available, 50);
  assert.equal(line.returnable, 50);
});
