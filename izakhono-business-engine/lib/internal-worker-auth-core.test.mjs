import test from 'node:test';
import assert from 'node:assert/strict';
import { checkInternalWorkerAuthorization } from './internal-worker-auth-core.mjs';

const token = '0123456789abcdef0123456789abcdef';

test('fails closed when the internal token is missing or too short', () => {
  assert.deepEqual(checkInternalWorkerAuthorization('', 'Bearer ' + token), {
    status: 503, error: 'internal_worker_auth_not_configured',
  });
  assert.deepEqual(checkInternalWorkerAuthorization('short', 'Bearer short'), {
    status: 503, error: 'internal_worker_auth_not_configured',
  });
});

test('rejects missing and non-bearer authorization headers', () => {
  assert.deepEqual(checkInternalWorkerAuthorization(token, null), {
    status: 401, error: 'internal_worker_auth_required',
  });
  assert.deepEqual(checkInternalWorkerAuthorization(token, token), {
    status: 401, error: 'internal_worker_auth_required',
  });
});

test('rejects an incorrect token', () => {
  assert.deepEqual(checkInternalWorkerAuthorization(token, 'Bearer ' + 'f'.repeat(32)), {
    status: 401, error: 'internal_worker_auth_required',
  });
});

test('accepts the exact configured bearer token', () => {
  assert.equal(checkInternalWorkerAuthorization(token, 'Bearer ' + token), null);
});

test('compares UTF-8 token bytes consistently', () => {
  const unicodeToken = '🔐'.repeat(8);
  assert.equal(checkInternalWorkerAuthorization(unicodeToken, 'Bearer ' + unicodeToken), null);
});
