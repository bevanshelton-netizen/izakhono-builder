import assert from "node:assert/strict";
import { createRateLimiter, RateLimitError, RateLimitUnavailableError } from "./supabase/functions/izakhono-one-api/_shared/rate-limit.mjs";

{
  const calls = [];
  const limiter = createRateLimiter({
    hash: async value => "sha256:" + value,
    db: async (...args) => { calls.push(args); return true; }
  });
  await limiter.consume("user-1", "one_owner_session");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "rpc/vf_consume_api_rate_limit");
  assert.equal(calls[0][1], "POST");
  assert.deepEqual(calls[0][2], {
    p_ip_hash: "sha256:izakhono-one-api:user-1",
    p_action: "one_owner_session",
    p_limit: 5,
    p_window_seconds: 900
  });
}
{
  const calls = [];
  const limiter = createRateLimiter({
    hash: async value => "hash:" + value,
    db: async (...args) => { calls.push(args); return true; }
  });
  await limiter.consume("one_setup-email:owner@example.test", "one_setup");
  await limiter.consume("one_adopt-token:legacy-hash", "one_adopt");
  assert.equal(calls[0][2].p_limit, 3);
  assert.equal(calls[0][2].p_window_seconds, 86400);
  assert.equal(calls[1][2].p_limit, 5);
  assert.equal(calls[1][2].p_window_seconds, 900);
}
{
  const limiter = createRateLimiter({
    hash: async value => "hash:" + value,
    db: async () => false
  });
  await assert.rejects(() => limiter.consume("user-2", "one_owner_session"), error =>
    error instanceof RateLimitError && error.retryAfterSeconds === 900
  );
}
{
  const limiter = createRateLimiter({
    hash: async value => "hash:" + value,
    db: async () => { throw new Error("database unavailable"); }
  });
  await assert.rejects(() => limiter.consume("user-3"), error =>
    error instanceof RateLimitUnavailableError
  );
}
{
  const limiter = createRateLimiter({
    hash: async value => "hash:" + value,
    db: async () => null
  });
  await assert.rejects(() => limiter.consume("user-4"), error =>
    error instanceof RateLimitUnavailableError
  );
}
console.log("IZAKHONO ONE rate-limit tests: PASS");
