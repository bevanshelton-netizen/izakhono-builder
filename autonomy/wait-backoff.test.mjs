import assert from 'node:assert/strict';
import { nextRetryAt, shouldDeferWaitingTask } from './wait-backoff.mjs';

const now = Date.parse('2026-12-05T00:00:00.000Z');
assert.equal(Date.parse(nextRetryAt(1, now)) - now, 5 * 60 * 1000);
assert.equal(Date.parse(nextRetryAt(2, now)) - now, 10 * 60 * 1000);
assert.equal(Date.parse(nextRetryAt(3, now)) - now, 20 * 60 * 1000);
assert.equal(Date.parse(nextRetryAt(100, now)) - now, 6 * 60 * 60 * 1000);

assert.equal(shouldDeferWaitingTask({status:'waiting'}, now), true);
assert.equal(shouldDeferWaitingTask({status:'waiting',retryAt:new Date(now + 1000).toISOString()}, now), true);
assert.equal(shouldDeferWaitingTask({status:'waiting',retryAt:new Date(now - 1000).toISOString()}, now), false);
assert.equal(shouldDeferWaitingTask({status:'waiting',retryAt:new Date(now + 1000).toISOString()}, now, true), false);
assert.equal(shouldDeferWaitingTask({status:'completed'}, now), false);

console.log('WAIT_BACKOFF_TEST=PASS');
