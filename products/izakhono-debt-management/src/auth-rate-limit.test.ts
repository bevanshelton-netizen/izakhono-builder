import {
  checkAuthenticationRateLimits,
  type AtomicRateLimitStore,
  type RateLimitBucket,
} from "./auth-rate-limit";

const account: RateLimitBucket = {
  keyDigest: "a".repeat(64), windowMs: 15 * 60 * 1000, limit: 10,
};
const source: RateLimitBucket = {
  keyDigest: "b".repeat(64), windowMs: 15 * 60 * 1000, limit: 30,
};
const now = new Date("2026-12-17T12:00:00.000Z");

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function storeWith(
  responder: (bucket: RateLimitBucket) => { count: number; windowStartedAt: string },
  seen: RateLimitBucket[] = [],
): AtomicRateLimitStore {
  return { async increment(bucket) { seen.push(bucket); return responder(bucket); } };
}

async function run() {
  const allowed = await checkAuthenticationRateLimits(
    storeWith(() => ({ count: 1, windowStartedAt: "2026-12-17T11:55:00.000Z" })),
    [account, source], now,
  );
  assert(allowed.allowed, "under-limit requests should pass");

  const seen: RateLimitBucket[] = [];
  const limited = await checkAuthenticationRateLimits(
    storeWith(bucket => ({
      count: bucket.keyDigest === account.keyDigest ? 11 : 31,
      windowStartedAt: "2026-12-17T11:55:00.000Z",
    }), seen),
    [account, source], now,
  );
  assert(!limited.allowed && limited.reason === "LIMITED", "over-limit requests must be denied");
  assert(limited.retryAfterSeconds === 600, "retry delay must use the longest active window");
  assert(seen.length === 2, "all buckets must be consumed even after one limit is exceeded");

  const unavailable = await checkAuthenticationRateLimits({
    async increment() { throw new Error("store unavailable"); },
  }, [account], now);
  assert(!unavailable.allowed && unavailable.reason === "STORE_UNAVAILABLE",
    "store failures must fail closed");

  const malformedStore = await checkAuthenticationRateLimits({
    async increment() { return { count: 0, windowStartedAt: "not-a-date" }; },
  }, [account], now);
  assert(!malformedStore.allowed && malformedStore.reason === "STORE_UNAVAILABLE",
    "malformed store responses must fail closed");

  const invalid = await checkAuthenticationRateLimits(
    storeWith(() => ({ count: 1, windowStartedAt: now.toISOString() })),
    [{ ...account, keyDigest: "raw-email@example.invalid" }], now,
  );
  assert(!invalid.allowed && invalid.reason === "INVALID_INPUT",
    "raw identifiers must not be accepted as bucket keys");

  const invalidWindow = await checkAuthenticationRateLimits(
    storeWith(() => ({ count: 1, windowStartedAt: now.toISOString() })),
    [{ ...account, windowMs: 0 }], now,
  );
  assert(!invalidWindow.allowed && invalidWindow.reason === "INVALID_INPUT",
    "invalid windows must be rejected");

  console.log("Authentication rate-limit policy tests passed");
}

run().catch(error => {
  console.error(error);
  throw error;
});
