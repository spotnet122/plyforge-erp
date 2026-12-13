import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FactoryStore } from '../src/services/factoryStore.js';

test('quotation moves through sales order to bill once', () => {
  const store = new FactoryStore();
  const data = store.getState();
  const quote = store.createQuotation({ partyId: data.parties[0].id,
    items: [{ productId: data.finishedProducts[0].id, qty: 2, ratePerSqFt: 50 }],
    gstRate: 18, taxMode: 'INTRA', loadingCharges: 0, freightCharges: 0 });
  const order = store.createSalesOrderFromQuote(quote.id);
  assert.equal(store.getState().quotations.find((item) => item.id === quote.id).status, 'ORDERED');
  assert.throws(() => store.convertQuotationToBill(quote.id), /open quotation/);
  const bill = store.convertSalesOrderToBill(order.id);
  assert.equal(bill.sourceOrderId, order.id);
  assert.equal(store.getState().salesOrders.find((item) => item.id === order.id).status, 'BILLED');
  assert.equal(store.getState().quotations.find((item) => item.id === quote.id).status, 'CONVERTED');
  assert.throws(() => store.convertSalesOrderToBill(order.id), /open sales order/);
});

test('cancelled order returns its quotation to open state', () => {
  const store = new FactoryStore();
  const data = store.getState();
  const quote = store.createQuotation({ partyId: data.parties[0].id,
    items: [{ productId: data.finishedProducts[0].id, qty: 1, ratePerSqFt: 50 }] });
  const order = store.createSalesOrderFromQuote(quote.id);
  store.cancelSalesOrder(order.id, 'Customer postponed');
  assert.equal(store.getState().quotations.find((item) => item.id === quote.id).status, 'OPEN');
});
