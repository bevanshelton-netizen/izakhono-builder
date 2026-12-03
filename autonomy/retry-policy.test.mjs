import assert from 'node:assert/strict';
import { isAttemptEligible, waitRetryState } from './retry-policy.mjs';

const now = Date.parse('2026-12-03T12:00:00.000Z');
const attempted = new Set();
assert.equal(isAttemptEligible('kora', { status: 'waiting' }, attempted, now), true);
attempted.add('kora');
assert.equal(isAttemptEligible('kora', { status: 'waiting' }, attempted, now), false,
  'a waiting task must not be retried twice in one runner invocation');
assert.equal(isAttemptEligible('kora', { status: 'waiting', nextAttemptAt: '2026-12-03T12:04:59.999Z' }, new Set(), now), false,
  'a task must respect its persisted retry delay');
assert.equal(isAttemptEligible('kora', { status: 'waiting', nextAttemptAt: '2026-12-03T12:05:00.000Z' }, new Set(), now + 5 * 60 * 1000), true,
  'a task becomes eligible when its retry delay expires');
assert.equal(isAttemptEligible('kora', { status: 'waiting', nextAttemptAt: 'not-a-date' }, new Set(), now), false,
  'corrupt retry timestamps must fail closed rather than trigger an immediate retry');
assert.equal(isAttemptEligible('kora', { status: 'waiting_owner' }, new Set(), now), false,
  'owner-gated tasks must wait for an owner action');
assert.equal(isAttemptEligible('kora', { status: 'completed' }, new Set(), now), false);
assert.equal(isAttemptEligible('kora', { status: 'blocked' }, new Set(), now), false);
assert.deepEqual(waitRetryState(now, 300000), { nextAttemptAt: '2026-12-03T12:05:00.000Z' });
console.log('Autonomy retry policy: 9 assertions passed.');
