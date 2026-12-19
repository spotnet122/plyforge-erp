import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseComparables, receiptRates } from '../src/utils/purchasing.js';
test('same material unit grade and thickness only', () => {
 const a={rawId:'x',unit:'KG',qty:2,purchaseDetails:{grade:'a',thickness:'2mm'}};
 assert.deepEqual(purchaseComparables([a,{...a,unit:'cft'},{...a,qty:0}],{rawId:'x',unit:'kg',grade:'A',thickness:'2mm'}),[a]);
});
test('keeps quoted landed and usable cost distinct', () => {
 assert.deepEqual(receiptRates({qty:4,rejectedQty:1,rate:10,freight:4,usableQty:3}),{quoted:10,landed:11,rejectPct:20,usable:44/3});
 assert.equal(receiptRates({qty:4,rate:10}).usable,null);
});
