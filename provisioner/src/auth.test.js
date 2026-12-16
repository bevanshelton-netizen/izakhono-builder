import assert from 'node:assert/strict';
import test from 'node:test';
import { isProvisionerOperator, safeErrorCode } from './auth.js';

test('only trusted app-metadata operator roles are accepted', () => {
  for (const role of ['owner', 'admin', 'super_admin']) {
    assert.equal(isProvisionerOperator({ app_metadata: { role } }), true);
  }
  assert.equal(isProvisionerOperator({ app_metadata: { role: 'user' } }), false);
  assert.equal(isProvisionerOperator({ user_metadata: { role: 'admin' } }), false);
  assert.equal(isProvisionerOperator({ app_metadata: {} }), false);
  assert.equal(isProvisionerOperator(null), false);
});

test('error responses expose only safe machine codes', () => {
  assert.equal(safeErrorCode({ code: 'P0001' }), 'P0001');
  assert.equal(safeErrorCode({ code: 'bad details\nsecret' }), 'INTERNAL_ERROR');
  assert.equal(safeErrorCode(new Error('contains private details')), 'INTERNAL_ERROR');
});
