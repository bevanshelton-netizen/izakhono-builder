import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createReleaseEvidenceAuthority } from "./release-evidence-authority.mjs";
import { verifyReleaseEvidence } from "../izakhono-fabric/release-evidence-contract.mjs";

const now = Date.now();
const packet = {
  schema: "izakhono.portfolio-release-evidence/v1",
  tenant_id: "tenant-a",
  platform_id: "platform-a",
  node: { id: "NODE01", identity_type: "software-runtime" },
  execution_host: { id: "host-a", kind: "virtual" },
  release: { id: "release-a", digest: "sha256:" + "a".repeat(64) },
  host: { activation_decision_ref: "host-evidence-a", decision: "READY_FOR_TRUSTED_FINALIZATION", public_live: false, promotion_authorized: false },
  edge: { route_evidence_ref: "edge-evidence-a", zone_id: "zone-a", route_id: "route-a", route_status: "verified", public_activation: false },
  issued_at: new Date(now - 1000).toISOString(),
  expires_at: new Date(now + 60_000).toISOString()
};
const host = {
  tenant_id: "tenant-a", platform_id: "platform-a", release_id: "release-a",
  release_digest: packet.release.digest, execution_host_id: "host-a",
  decision: "READY_FOR_TRUSTED_FINALIZATION", public_live: false, promotion_authorized: false
};
const edge = {
  tenant_id: "tenant-a", platform_id: "platform-a", release_id: "release-a",
  release_digest: packet.release.digest, execution_host_id: "host-a",
  zone_id: "zone-a", route_id: "route-a", route_status: "verified", public_activation: false
};

function adapters(overrides = {}) {
  const pair = generateKeyPairSync("ed25519");
  const audit = [];
  return {
    audit,
    pair,
    value: {
      now: () => now,
      evidenceResolver: {
        resolveHost: async () => host,
        resolveEdge: async () => edge,
        ...overrides.evidenceResolver
      },
      ownerApprovalVerifier: {
        verify: async () => ({
          approved: true, tenant_id: "tenant-a", platform_id: "platform-a",
          release_digest: packet.release.digest, approval_id: "approval-a"
        }),
        ...overrides.ownerApprovalVerifier
      },
      keyRegistry: {
        getActiveSigningKey: async () => ({ key_id: "fortress-test-key", private_key: pair.privateKey }),
        ...overrides.keyRegistry
      },
      auditSink: { record: async event => audit.push(event), ...overrides.auditSink }
    }
  };
}

test("attests only after resolving same-tenant, same-release HOST and EDGE evidence and owner approval", async () => {
  const fixture = adapters();
  const result = await createReleaseEvidenceAuthority(fixture.value).attest(packet);
  assert.equal(result.accepted_for_release_review, true);
  assert.equal(result.public_live, false);
  assert.equal(result.promotion_authorized, false);
  assert.equal(result.key_id, "fortress-test-key");
  assert.equal(fixture.audit.length, 1);
  assert.equal(fixture.audit[0].owner_approval_id, "approval-a");
});

test("fails closed when either evidence reference cannot be resolved", async () => {
  const fixture = adapters({ evidenceResolver: { resolveEdge: async () => null } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /could not resolve/);
  assert.equal(fixture.audit.length, 0);
});

test("rejects cross-tenant or mismatched release evidence", async () => {
  const fixture = adapters({ evidenceResolver: { resolveHost: async () => ({ ...host, tenant_id: "tenant-b" }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /tenant mismatch/);
  assert.equal(fixture.audit.length, 0);
});

test("rejects owner approval outside the exact release scope", async () => {
  const fixture = adapters({ ownerApprovalVerifier: { verify: async () => ({
    approved: true, tenant_id: "tenant-a", platform_id: "platform-a", release_digest: "sha256:" + "b".repeat(64)
  }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /owner approval/);
  assert.equal(fixture.audit.length, 0);
});

test("rejects missing trusted signing key and does not fall back to a generated key", async () => {
  const fixture = adapters({ keyRegistry: { getActiveSigningKey: async () => null } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /trusted signing key is unavailable/);
  assert.equal(fixture.audit.length, 0);
});

test("rejects packet that attempts to identify NODE01 as a physical host", async () => {
  const fixture = adapters();
  const invalid = { ...packet, node: { id: "NODE01", identity_type: "physical" } };
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(invalid), /NODE01 must retain/);
});

test("cryptographically binds the signing key identifier", async () => {
  const fixture = adapters();
  const result = await createReleaseEvidenceAuthority(fixture.value).attest(packet);
  assert.equal(verifyReleaseEvidence(packet, result.envelope, fixture.pair.publicKey, { now }).valid, true);
  const changed = { ...result.envelope, key_id: "other-fortress-key" };
  assert.equal(verifyReleaseEvidence(packet, changed, fixture.pair.publicKey, { now }).valid, false);
});
