const POLICIES = Object.freeze({
  one_owner_session: Object.freeze({ limit: 5, windowSeconds: 900 }),
  one_setup: Object.freeze({ limit: 3, windowSeconds: 86400 }),
  one_adopt: Object.freeze({ limit: 5, windowSeconds: 900 }),
  one_owner_api: Object.freeze({ limit: 120, windowSeconds: 60 })
});

export class RateLimitError extends Error {
  constructor(retryAfterSeconds) {
    super("too_many_requests");
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class RateLimitUnavailableError extends Error {
  constructor() {
    super("rate_limit_unavailable");
    this.name = "RateLimitUnavailableError";
  }
}

export function createRateLimiter({ db, hash }) {
  if (typeof db !== "function" || typeof hash !== "function") {
    throw new TypeError("Rate limiter requires database and hash functions.");
  }

  async function consume(identity, action = "one_owner_api") {
    const policy = POLICIES[action] || POLICIES.one_owner_api;
    const rawIdentity = String(identity || "").trim();
    if (!rawIdentity) throw new RateLimitUnavailableError();

    let bucketHash;
    try {
      bucketHash = await hash("izakhono-one-api:" + rawIdentity);
      const allowed = await db("rpc/vf_consume_api_rate_limit", "POST", {
        p_ip_hash: bucketHash,
        p_action: action in POLICIES ? action : "one_owner_api",
        p_limit: policy.limit,
        p_window_seconds: policy.windowSeconds
      });
      if (allowed === false) throw new RateLimitError(policy.windowSeconds);
      if (allowed !== true) throw new RateLimitUnavailableError();
    } catch (error) {
      if (error instanceof RateLimitError || error instanceof RateLimitUnavailableError) throw error;
      throw new RateLimitUnavailableError();
    }
  }

  return Object.freeze({ consume });
}
