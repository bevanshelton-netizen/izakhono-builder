import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as signBytes, createHash } from "node:crypto";
import { createFortressSigningKeyAdapter } from "./signing-key-provider.mjs";

const scope = { tenantId: "tenant-a", platformId: "platform-a" };
const digest = createHash("sha256").update("release-v1").digest("hex");
const pair = generateKeyPairSync("ed25519");
const publicKey = pair.publicKey.export({ type: "spki", format: "pem" });
let auditEvents = [];
let revoked = false;
let active = { keyId: "key-1", algorithm: "Ed25519", purpose: "portfolio-release-evidence",
  tenantId: scope.tenantId, platformId: scope.platformId, status: "active" };
const provider = {
  async getActiveKey(s) { assert.deepEqual(s, { ...scope, purpose: "portfolio-release-evidence" }); return active; },
  async sign({ keyId, message }) { return signBytes(null, message, pair.privateKey); },
  async getPublicKey({ keyId }) { return keyId === "key-1" ? publicKey : null; },
  async rotate() { active = { ...active, keyId: "key-2" }; return { keyId: "key-2" }; },
  async revoke() { revoked = true; active = { ...active, status: "revoked" }; },
};
const auditSink = { async record(event) { auditEvents.push(event); } };

test("signs exact release digest with key ID bound into signature and verifies", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink });
  const envelope = await adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" });
  assert.equal(envelope.key_id, "key-1");
  assert.equal(await adapter.verifyReleaseDigest({ ...scope, releaseDigest: digest, envelope }), true);
  assert.equal(await adapter.verifyReleaseDigest({ ...scope, releaseDigest: createHash("sha256").update("changed").digest("hex"), envelope }), false);
  assert.equal(auditEvents[0].eventType, "signing_key.digest_signed");
});

test("fails closed on tenant/platform scope mismatch and inactive keys", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink });
  await assert.rejects(adapter.signReleaseDigest({ ...scope, tenantId: "tenant-b", releaseDigest: digest, actor: "owner-1" }), /SCOPE_OR_STATUS_INVALID/);
  active = { ...active, tenantId: "tenant-a", platformId: "platform-a", status: "revoked" };
  await assert.rejects(adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" }), /SCOPE_OR_STATUS_INVALID/);
});

test("audit outage prevents successful signing result", async () => {
  active = { keyId: "key-1", algorithm: "Ed25519", purpose: "portfolio-release-evidence",
    tenantId: scope.tenantId, platformId: scope.platformId, status: "active" };
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink: { async record() { throw new Error("audit unavailable"); } } });
  await assert.rejects(adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" }), /audit unavailable/);
});

test("rotation and revocation require actor/reason and are audited", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink });
  assert.deepEqual(await adapter.rotate({ ...scope, actor: "owner-1", reason: "scheduled rotation" }), { keyId: "key-2", status: "active" });
  assert.deepEqual(await adapter.revoke({ ...scope, keyId: "key-2", actor: "owner-1", reason: "compromise" }), { keyId: "key-2", status: "revoked" });
  assert.equal(revoked, true);
  assert.deepEqual(auditEvents.slice(-2).map(x => x.eventType), ["signing_key.rotated", "signing_key.revoked"]);
});
