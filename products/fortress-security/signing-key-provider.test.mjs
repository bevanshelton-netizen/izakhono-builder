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
  async getActiveKey(s) { assert.equal(s.purpose, "portfolio-release-evidence"); return active; },
  async sign({ keyId, message }) { return signBytes(null, message, pair.privateKey); },
  async getPublicKey({ keyId }) { return keyId === "key-1" ? publicKey : null; },
  async rotate() { active = { ...active, keyId: "key-2" }; return { keyId: "key-2", status: "active", tenantId: scope.tenantId, platformId: scope.platformId, purpose: "portfolio-release-evidence" }; },
  async revoke() { revoked = true; active = { ...active, status: "revoked" }; },
};
const auditSink = { async record(event) { auditEvents.push(event); } };
const ownerAuthority = { async verify({ scope: requestedScope, principalId }) { return { authenticated: true, active: true, role: "OWNER", tenantId: requestedScope.tenantId, platformId: requestedScope.platformId, principalId }; } };

test("signs exact release digest with key ID bound into signature and verifies", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink, ownerAuthority });
  const envelope = await adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" });
  assert.equal(envelope.key_id, "key-1");
  assert.equal(await adapter.verifyReleaseDigest({ ...scope, releaseDigest: digest, envelope }), true);
  assert.equal(await adapter.verifyReleaseDigest({ ...scope, releaseDigest: createHash("sha256").update("changed").digest("hex"), envelope }), false);
  assert.deepEqual(auditEvents.slice(0, 2).map(x => x.eventType), ["signing_key.digest_sign_requested", "signing_key.digest_signed"]);
});

test("fails closed on tenant/platform scope mismatch and inactive keys", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink, ownerAuthority });
  await assert.rejects(adapter.signReleaseDigest({ ...scope, tenantId: "tenant-b", releaseDigest: digest, actor: "owner-1" }), /FORTRESS_SIGNING_KEY_SCOPE_OR_STATUS_INVALID/);
  active = { ...active, tenantId: "tenant-a", platformId: "platform-a", status: "revoked" };
  await assert.rejects(adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" }), /SCOPE_OR_STATUS_INVALID/);
});

test("audit outage prevents successful signing result", async () => {
  active = { keyId: "key-1", algorithm: "Ed25519", purpose: "portfolio-release-evidence",
    tenantId: scope.tenantId, platformId: scope.platformId, status: "active" };
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink: { async record() { throw new Error("audit unavailable"); } }, ownerAuthority });
  await assert.rejects(adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" }), /audit unavailable/);
});

test("rotation and revocation require actor/reason and are audited", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink, ownerAuthority });
  assert.deepEqual(await adapter.rotate({ ...scope, actor: "owner-1", reason: "scheduled rotation" }), { keyId: "key-2", status: "active" });
  assert.deepEqual(await adapter.revoke({ ...scope, keyId: "key-2", actor: "owner-1", reason: "compromise" }), { keyId: "key-2", status: "revoked" });
  assert.equal(revoked, true);
  assert.deepEqual(auditEvents.slice(-3).map(x => x.eventType), ["signing_key.rotation_requested", "signing_key.revocation_requested", "signing_key.revoked"]);
});

test("rejects key lifecycle requests without matching active owner authority", async () => {
  const adapter = createFortressSigningKeyAdapter({ provider, auditSink, ownerAuthority: {
    async verify() { return { authenticated: true, active: true, role: "OWNER", tenantId: "another-tenant", platformId: scope.platformId, principalId: "owner-1" }; }
  } });
  await assert.rejects(adapter.rotate({ ...scope, actor: "owner-1", reason: "rotation" }), /FORTRESS_OWNER_AUTHORITY_REQUIRED/);
  await assert.rejects(adapter.signReleaseDigest({ ...scope, releaseDigest: digest, actor: "owner-1" }), /FORTRESS_OWNER_AUTHORITY_REQUIRED/);
});
