import test from "node:test";
import assert from "node:assert/strict";
import { buildIkhokhaSignaturePayload, signIkhokhaRequest, verifyIkhokhaCallback } from "../ikhokha.mjs";

test("iKhokha signing payload escapes quotes, apostrophes, backslashes and nulls", () => {
  const raw = ['{','"','a','"',':','"','b',"'",'c','\\','d','"',String.fromCharCode(0),'}'].join("");
  const signed = buildIkhokhaSignaturePayload("/callback", raw);
  assert.ok(signed.startsWith("/callback"));
  assert.ok(signed.includes('\\\"'));
  assert.ok(signed.includes("\\'"));
  assert.ok(signed.includes("\\\\"));
  assert.ok(signed.includes("\\0"));
});

test("iKhokha callback signature accepts the exact payload and rejects tampering", () => {
  const body = { paylinkID: "link-1", status: "SUCCESS", externalTransactionID: "order-1", responseCode: "00" };
  const signature = signIkhokhaRequest("/api/payments/ikhokha/callback", JSON.stringify(body), "test-secret");
  assert.equal(verifyIkhokhaCallback("/api/payments/ikhokha/callback", body, signature, "test-secret"), true);
  assert.equal(verifyIkhokhaCallback("/api/payments/ikhokha/callback", { ...body, status: "FAILURE" }, signature, "test-secret"), false);
  assert.equal(verifyIkhokhaCallback("/wrong-path", body, signature, "test-secret"), false);
  assert.equal(verifyIkhokhaCallback("/api/payments/ikhokha/callback", body, "not-a-signature", "test-secret"), false);
});
