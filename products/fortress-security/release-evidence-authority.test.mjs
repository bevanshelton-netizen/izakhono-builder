import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createReleaseEvidenceAuthority } from "./release-evidence-authority.mjs";
import { canonicalJson, verifyReleaseEvidence } from "../izakhono-fabric/release-evidence-contract.mjs";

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
const digest = value => createHash("sha256").update(canonicalJson(value)).digest("hex");

function adapters(overrides = {}) {
  const pair = generateKeyPairSync("ed25519");
  const audit = [];
  const signed = [];
  const approval = {
    approved: true, decision: "approved", tenant_id: "tenant-a", platform_id: "platform-a",
    release_id: "release-a", release_digest: packet.release.digest, execution_host_id: "host-a",
    host_evidence_ref: packet.host.activation_decision_ref, host_evidence_digest: digest(host),
    edge_evidence_ref: packet.edge.route_evidence_ref, edge_evidence_digest: digest(edge),
    approver_id: "owner-1", approval_id: "approval-a", decision_id: "decision-a",
    expires_at: new Date(now + 30_000).toISOString()
  };
  return {
    audit, signed, pair, approval,
    value: {
      now: () => now,
      evidenceResolver: {
        resolveHost: async () => host,
        resolveEdge: async () => edge,
        ...overrides.evidenceResolver
      },
      ownerApprovalVerifier: {
        verifyAndClaim: async () => approval,
        ...overrides.ownerApprovalVerifier
      },
      signingService: {
        async signReleaseDigest({ releaseDigest }) {
          signed.push(releaseDigest);
          return {
            algorithm: "Ed25519", key_id: "fortress-test-key", digest: releaseDigest,
            signature: sign(null, Buffer.from(releaseDigest + ":fortress-test-key"), pair.privateKey).toString("base64url")
          };
        },
        ...overrides.signingService
      },
      auditSink: { record: async event => audit.push(event), ...overrides.auditSink }
    }
  };
}

test("attests only after exact HOST, EDGE and release-specific owner approval verification", async () => {
  const fixture = adapters();
  const result = await createReleaseEvidenceAuthority(fixture.value).attest(packet);
  assert.equal(result.accepted_for_release_review, true);
  assert.equal(result.public_live, false);
  assert.equal(result.promotion_authorized, false);
  assert.equal(result.key_id, "fortress-test-key");
  assert.equal(fixture.audit.length, 1);
  assert.equal(fixture.audit[0].owner_approval_id, "approval-a");
  assert.equal(fixture.audit[0].owner_decision_id, "decision-a");
  assert.equal(fixture.audit[0].host_evidence_digest, digest(host));
  assert.equal(fixture.audit[0].edge_evidence_digest, digest(edge));
  assert.equal(verifyReleaseEvidence(packet, result.envelope, fixture.pair.publicKey, { now }).valid, true);
});

test("fails closed when either evidence reference cannot be resolved", async () => {
  const fixture = adapters({ evidenceResolver: { resolveEdge: async () => null } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /could not resolve/);
  assert.equal(fixture.audit.length, 0);
  assert.equal(fixture.signed.length, 0);
});

test("rejects cross-tenant or mismatched release evidence", async () => {
  const fixture = adapters({ evidenceResolver: { resolveHost: async () => ({ ...host, tenant_id: "tenant-b" }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /tenant mismatch/);
  assert.equal(fixture.audit.length, 0);
  assert.equal(fixture.signed.length, 0);
});

test("rejects owner approval bound to another release digest", async () => {
  const fixture = adapters({ ownerApprovalVerifier: { verifyAndClaim: async () => ({ ...adapters().approval, release_digest: "sha256:" + "b".repeat(64) }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /owner approval release_digest mismatch/);
  assert.equal(fixture.signed.length, 0);
});

test("rejects approval with altered HOST or EDGE evidence references and digests", async () => {
  const fixture = adapters({ ownerApprovalVerifier: { verifyAndClaim: async () => ({ ...adapters().approval, edge_evidence_ref: "edge-other" }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /owner approval edge_evidence_ref mismatch/);
  assert.equal(fixture.signed.length, 0);
});

test("rejects expired approval", async () => {
  const fixture = adapters({ ownerApprovalVerifier: { verifyAndClaim: async () => ({ ...adapters().approval, expires_at: new Date(now - 1).toISOString() }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /expired/);
  assert.equal(fixture.signed.length, 0);
});

test("rejects missing trusted signer and does not accept caller-supplied private keys", async () => {
  const fixture = adapters({ signingService: { signReleaseDigest: async () => null } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /invalid release signature/);
  assert.equal(fixture.audit.length, 0);
});

test("does not return an attestation when the durable attestation audit write fails", async () => {
  const fixture = adapters({ auditSink: { record: async () => { throw new Error("audit unavailable"); } } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /audit unavailable/);
  assert.equal(fixture.audit.length, 0);
  assert.equal(fixture.signed.length, 1);
});

test("rejects packet that attempts to identify NODE01 as a physical host", async () => {
  const fixture = adapters();
  const invalid = { ...packet, node: { id: "NODE01", identity_type: "physical" } };
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(invalid), /NODE01 must retain/);
  assert.equal(fixture.signed.length, 0);
});

test("rejects owner approval that outlives the release evidence packet", async () => {
  const fixture = adapters({ ownerApprovalVerifier: { verifyAndClaim: async () => ({
    ...adapters().approval, expires_at: new Date(now + 2 * 60 * 60 * 1000).toISOString()
  }) } });
  await assert.rejects(() => createReleaseEvidenceAuthority(fixture.value).attest(packet), /expired or has no valid expiry/);
  assert.equal(fixture.signed.length, 0);
});
