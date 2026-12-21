import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyOperatorToken, authorizeRole, auditOperatorEvent } from "../auth.mjs";

const secret = "test-only-secret-that-is-longer-than-thirty-two-bytes";
function token(claims = {}) {
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = enc({ alg: "HS256", typ: "JWT" });
  const payload = enc({
    iss: "izakhono-host",
    aud: "izakhono-host-control-plane",
    sub: "test-operator",
    role: "operator",
    iat: 1_900_000_000,
    exp: 1_900_000_600,
    ...claims
  });
  const signature = createHmac("sha256", secret).update(header + "." + payload).digest("base64url");
  return header + "." + payload + "." + signature;
}

test("verifies signed operator token and returns minimal principal", () => {
  const result = verifyOperatorToken(token(), secret, 1_900_000_000);
  assert.deepEqual(result, { ok: true, principal: { subject: "test-operator", role: "operator" } });
});

test("rejects missing or short secret and tampered token", () => {
  assert.equal(verifyOperatorToken(token(), "", 1_900_000_000).reason, "auth-not-configured");
  const tampered = token().slice(0, -1) + "x";
  assert.equal(verifyOperatorToken(tampered, secret, 1_900_000_000).ok, false);
});

test("rejects expired token, wrong audience and unknown role", () => {
  assert.equal(verifyOperatorToken(token({ exp: 10 }), secret, 11).reason, "expired-token");
  assert.equal(verifyOperatorToken(token({ aud: "other" }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ role: "root" }), secret, 1_900_000_000).reason, "invalid-role");
});

test("role authorization is explicit and audit records contain no token", () => {
  const principal = { subject: "operator-7", role: "operator" };
  assert.equal(authorizeRole(principal, ["viewer", "operator"]), true);
  assert.equal(authorizeRole(principal, ["admin"]), false);
  let line = "";
  const record = auditOperatorEvent({ event: "operator-access", ...principal, outcome: "allowed" }, value => { line = value; });
  assert.equal(record.subject, "operator-7");
  assert.equal(line.includes("secret"), false);
});

test("rejects oversized bearer tokens and unsafe or oversized subjects", () => {
  assert.equal(verifyOperatorToken("x".repeat(8193), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ sub: "operator\nforged-log-entry" }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ sub: "x".repeat(129) }), secret, 1_900_000_000).reason, "invalid-token");
});

test("rejects excessive token lifetime and invalid not-before or issued-at claims", () => {
  assert.equal(verifyOperatorToken(token({ exp: 1_900_004_000 }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ nbf: 1_900_000_100 }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ exp: 1_900_000_010, nbf: 1_900_000_020 }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ iat: 1_900_000_100 }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ iat: 1_899_900_000 }), secret, 1_900_000_000).reason, "invalid-token");
  const missingIssuedAt = token();
  const [header, payload] = missingIssuedAt.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  delete claims.iat;
  const unsignedPayload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", secret).update(header + "." + unsignedPayload).digest("base64url");
  assert.equal(verifyOperatorToken(header + "." + unsignedPayload + "." + signature, secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ iat: 1_900_000_000, exp: 1_900_003_601 }), secret, 1_900_000_000).reason, "invalid-token");
  assert.equal(verifyOperatorToken(token({ iat: 1_900_000_000, nbf: 1_900_000_000 }), secret, 1_900_000_000).ok, true);
});
