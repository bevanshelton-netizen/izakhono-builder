export interface RateLimitBucket {
  /** Opaque keyed digest; never a raw email address, username or IP address. */
  keyDigest: string;
  /** Fixed-window duration in milliseconds. */
  windowMs: number;
  /** Maximum attempts permitted in the window. */
  limit: number;
}
export interface RateLimitCounterResult {
  count: number;
  windowStartedAt: string;
}
export interface AtomicRateLimitStore {
  /** Must atomically increment/create the fixed-window counter across all runtime instances. */
  increment(bucket: RateLimitBucket, now: string): Promise<RateLimitCounterResult>;
}
export type RateLimitDecision =
  | { allowed: true; retryAfterSeconds: 0 }
  | { allowed: false; retryAfterSeconds: number; reason: "LIMITED" | "STORE_UNAVAILABLE" | "INVALID_INPUT" };

const DIGEST = /^[0-9a-f]{64}$/i;
const MAX_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_LIMIT = 100_000;

function validBucket(bucket: RateLimitBucket): boolean {
  return !!bucket && DIGEST.test(bucket.keyDigest) &&
    Number.isSafeInteger(bucket.windowMs) && bucket.windowMs > 0 && bucket.windowMs <= MAX_WINDOW_MS &&
    Number.isSafeInteger(bucket.limit) && bucket.limit > 0 && bucket.limit <= MAX_LIMIT;
}

/**
 * Enforces multiple independent fixed-window limits through a shared atomic store.
 * All buckets are consumed even if one is already over limit, reducing information
 * leakage about which dimension triggered the denial. Store errors fail closed.
 *
 * The caller must derive keyDigest with a server-held keyed hash (for example HMAC-SHA-256)
 * over canonical account/source identifiers. Never pass raw identifiers or log digests.
 */
export async function checkAuthenticationRateLimits(
  store: AtomicRateLimitStore,
  buckets: readonly RateLimitBucket[],
  now = new Date(),
): Promise<RateLimitDecision> {
  if (!store || typeof store.increment !== "function" || !Array.isArray(buckets) ||
      buckets.length < 1 || buckets.length > 8 || !(now instanceof Date) ||
      !Number.isFinite(now.getTime()) || !buckets.every(validBucket)) {
    return { allowed: false, retryAfterSeconds: 0, reason: "INVALID_INPUT" };
  }

  const issuedAt = now.toISOString();
  let denied = false;
  let retryAfterSeconds = 0;
  try {
    for (const bucket of buckets) {
      const result = await store.increment(bucket, issuedAt);
      if (!result || !Number.isSafeInteger(result.count) || result.count < 1 ||
          typeof result.windowStartedAt !== "string") {
        throw new Error("Invalid atomic rate-limit store response");
      }
      const started = Date.parse(result.windowStartedAt);
      if (!Number.isFinite(started) || started > now.getTime()) {
        throw new Error("Invalid rate-limit window timestamp");
      }
      if (result.count > bucket.limit) {
        denied = true;
        const remaining = Math.max(1, Math.ceil((started + bucket.windowMs - now.getTime()) / 1000));
        retryAfterSeconds = Math.max(retryAfterSeconds, remaining);
      }
    }
  } catch {
    return { allowed: false, retryAfterSeconds: 0, reason: "STORE_UNAVAILABLE" };
  }

  return denied
    ? { allowed: false, retryAfterSeconds, reason: "LIMITED" }
    : { allowed: true, retryAfterSeconds: 0 };
}
