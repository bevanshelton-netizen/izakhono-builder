import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAuthoritativeStatusRequest,
  hmacSha256Hex,
  majorToMinorUnits,
  verifyAuthoritativeStatus,
} from "../supabase/functions/izakhono-pay-ikhokha-webhook/helpers.mjs";

test("iKhokha status lookup signs the complete path including the externalReference query", async () => {
  const request = await buildAuthoritativeStatusRequest("IZP-TEST-123", "app-id", "app-secret");
  const url = new URL(request.url);
  assert.equal(url.pathname, "/public-api/v1/api/getStatus/external");
  assert.equal(url.searchParams.get("externalReference"), "IZP-TEST-123");
  assert.equal(request.signedPath, url.pathname + url.search);
  assert.equal(request.headers["IK-SIGN"], await hmacSha256Hex("app-secret", url.pathname + url.search));
  assert.notEqual(request.headers["IK-SIGN"], await hmacSha256Hex("app-secret", url.pathname));
});

test("major-unit amounts are converted to exact integer minor units", () => {
  assert.equal(majorToMinorUnits("10"), "1000");
  assert.equal(majorToMinorUnits("10.5"), "1050");
  assert.equal(majorToMinorUnits("10.05"), "1005");
  assert.throws(() => majorToMinorUnits("10.005"), /invalid_major_amount/);
});

test("authoritative PAID status requires exact paylink, amount and ZAR currency", () => {
  assert.deepEqual(
    verifyAuthoritativeStatus(
      { paylinkID: "PL-1", status: "PAID", amount: 1050 },
      { paylinkId: "PL-1", amountMinor: "1050", currency: "ZAR" },
    ),
    { ok: true, status: "PAID" },
  );
});

test("authoritative status rejects paylink and amount mismatches", () => {
  assert.equal(
    verifyAuthoritativeStatus(
      { paylinkID: "PL-OTHER", status: "PAID", amount: 1050 },
      { paylinkId: "PL-1", amountMinor: "1050", currency: "ZAR" },
    ).reason,
    "paylink_id_mismatch",
  );
  assert.equal(
    verifyAuthoritativeStatus(
      { paylinkID: "PL-1", status: "PAID", amount: 1049 },
      { paylinkId: "PL-1", amountMinor: "1050", currency: "ZAR" },
    ).reason,
    "amount_mismatch",
  );
});

test("pending provider status remains retryable and unsupported currency fails closed", () => {
  assert.equal(
    verifyAuthoritativeStatus(
      { paylinkID: "PL-1", status: "PENDING", amount: 1050 },
      { paylinkId: "PL-1", amountMinor: "1050", currency: "ZAR" },
    ).retryable,
    true,
  );
  assert.equal(
    verifyAuthoritativeStatus(
      { paylinkID: "PL-1", status: "PAID", amount: 1050 },
      { paylinkId: "PL-1", amountMinor: "1050", currency: "USD" },
    ).reason,
    "unsupported_currency",
  );
});
