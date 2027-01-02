/**
 * Shared bounded scheduling primitives for IZAKHONO native workers.
 * The durable queue/lease store remains authoritative across processes; this
 * module standardises safe per-invocation concurrency and ordered result capture.
 */
export function resolveConcurrency(value, options = {}) {
  const min = Number.isInteger(options.min) ? options.min : 1;
  const max = Number.isInteger(options.max) ? options.max : 16;
  const fallback = Number.isInteger(options.defaultValue) ? options.defaultValue : 4;
  if (min < 1 || max < min || fallback < min || fallback > max) {
    throw new Error("Invalid workforce concurrency policy");
  }
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Concurrency must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

/**
 * Run independent work items through a fixed number of lanes.
 * Results retain input order even when tasks finish out of order.
 * A handler rejection rejects the pool; callers that need task isolation
 * should convert an individual failure into a result inside their handler.
 */
export async function runBoundedPool(items, concurrency, handler) {
  if (!Array.isArray(items)) throw new Error("Work items must be an array");
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
    throw new Error("Pool concurrency must be an integer between 1 and 16");
  }
  if (typeof handler !== "function") throw new Error("Pool handler is required");
  const results = new Array(items.length);
  let cursor = 0;
  const laneCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: laneCount }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await handler(items[index], index);
    }
  }));
  return results;
}
