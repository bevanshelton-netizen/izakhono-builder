import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedOrigin,
  isUuid,
  parseTransactionLimit,
} from "../supabase/functions/izakhono-pay-merchant-api/helpers.mjs";

test("merchant API CORS only permits the configured dashboard origin", () => {
  assert.equal(isAllowedOrigin("https://pay.izakhono.africa", "https://pay.izakhono.africa"), true);
  assert.equal(isAllowedOrigin("https://attacker.example", "https://pay.izakhono.africa"), false);
  assert.equal(isAllowedOrigin(null, "https://pay.izakhono.africa"), true);
});

test("merchant API transaction limit is bounded to 1..100", () => {
  assert.equal(parseTransactionLimit(null), 25);
  assert.equal(parseTransactionLimit("1"), 1);
  assert.equal(parseTransactionLimit("100"), 100);
  assert.throws(() => parseTransactionLimit("0"), /invalid_limit/);
  assert.throws(() => parseTransactionLimit("101"), /invalid_limit/);
  assert.throws(() => parseTransactionLimit("many"), /invalid_limit/);
});

test("merchant API account scope requires a UUID", () => {
  assert.equal(isUuid("11111111-2222-4333-8444-555555555555"), true);
  assert.equal(isUuid("not-a-uuid"), false);
});
