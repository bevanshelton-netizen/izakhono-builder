const BASE_DELAY_MS = 5 * 60 * 1000;
const MAX_DELAY_MS = 6 * 60 * 60 * 1000;

export function nextRetryAt(attempts, now = Date.now()) {
  const count = Math.max(1, Math.floor(Number(attempts) || 1));
  const exponent = Math.min(count - 1, 8);
  const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * (2 ** exponent));
  return new Date(now + delay).toISOString();
}

export function shouldDeferWaitingTask(current, now = Date.now(), force = false) {
  if (force || !current || !['waiting', 'waiting_owner'].includes(current.status)) return false;
  const retryAt = Date.parse(current.retryAt || '');
  return !Number.isFinite(retryAt) || retryAt > now;
}
