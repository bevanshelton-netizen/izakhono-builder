import assert from 'node:assert/strict';
import test from 'node:test';
import { isProvisionerOperator, safeErrorCode } from './auth.js';

test('only explicitly allowlisted authenticated user IDs are accepted', () => {
  const owner = { id: 'owner-user-id', app_metadata: {} };
  assert.equal(isProvisionerOperator(owner, ['owner-user-id']), true);
  assert.equal(isProvisionerOperator(owner, []), false);
  assert.equal(isProvisionerOperator(owner, ['another-user-id']), false);
  assert.equal(isProvisionerOperator({ id: 'owner-user-id', user_metadata: { role: 'admin' } }, []), false);
  assert.equal(isProvisionerOperator(null, ['owner-user-id']), false);
  assert.equal(isProvisionerOperator({ app_metadata: { role: 'owner' } }, ['owner-user-id']), false);
});

test('error responses expose only safe machine codes', () => {
  assert.equal(safeErrorCode({ code: 'P0001' }), 'P0001');
  assert.equal(safeErrorCode({ code: 'bad details\\nsecret' }), 'INTERNAL_ERROR');
  assert.equal(safeErrorCode(new Error('contains private details')), 'INTERNAL_ERROR');
});
