export function isAttemptEligible(taskId, current, attemptedThisRun, now = Date.now()) {
  if (attemptedThisRun.has(taskId)) return false;
  if (['completed', 'blocked', 'waiting_owner'].includes(current.status)) return false;
  if (current.nextAttemptAt) {
    const retryAt = Date.parse(current.nextAttemptAt);
    // Corrupt persisted retry state must fail closed, not trigger an immediate retry loop.
    if (!Number.isFinite(retryAt) || retryAt > now) return false;
  }
  return true;
}

export function waitRetryState(now = Date.now(), delayMs = 5 * 60 * 1000) {
  return { nextAttemptAt: new Date(now + delayMs).toISOString() };
}
