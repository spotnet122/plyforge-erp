import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whatsappLink } from '../src/utils/sharing.js';

test('WhatsApp sharing targets the registered Indian mobile number', () => {
  assert.equal(whatsappLink('98765 43210', 'Demo bill'), 'https://wa.me/919876543210?text=Demo%20bill');
  assert.throws(() => whatsappLink('', 'Demo bill'), /valid mobile/);
});
