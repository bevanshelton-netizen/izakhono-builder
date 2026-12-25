import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  RELEASE_EVIDENCE_SCHEMA,
  signReleaseEvidence,
  verifyReleaseEvidence
} from "./release-evidence-contract.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const now = Date.parse("2026-12-26T12:00:00.000Z");
function packet(overrides = {}) {
  return {
    schema: RELEASE_EVIDENCE_SCHEMA,
    tenant_id: "izakhono-africa",
    platform_id: "kora",
    node: { id: "NODE01", identity_type: "software-runtime" },
    execution_host: { id: "owned-host-01", kind: "virtual" },
    release: { id: "release-20261226", digest: "sha256:" + "a".repeat(64) },
    host: {
      activation_decision_ref: "host-decision-001",
      decision: "READY_FOR_TRUSTED_FINALIZATION",
      public_live: false,
      promotion_authorized: false
    },
    edge: {
      route_evidence_ref: "edge-route-evidence-001",
      zone_id: "zone-001",
      route_id: "route-001",
      route_status: "verified",
      public_activation: false
    },
    issued_at: new Date(now - 1000).toISOString(),
    expires_at: new Date(now + 60 * 60 * 1000).toISOString(),
    ...overrides
  };
}

test("FORTRESS attestation binds tenant, platform, NODE01, host and immutable release", () => {
  const value = packet();
  const envelope = signReleaseEvidence(value, privateKey);
  const result = verifyReleaseEvidence(value, envelope, publicKey, {
    now, tenant_id: "izakhono-africa", platform_id: "kora"
  });
  assert.equal(result.valid, true);
  assert.equal(result.accepted_for_release_review, true);
  assert.equal(result.public_live, false);
  assert.equal(result.promotion_authorized, false);
});

test("rejects a different tenant or platform even with a valid signature", () => {
  const value = packet();
  const envelope = signReleaseEvidence(value, privateKey);
  assert.equal(verifyReleaseEvidence(value, envelope, publicKey, { now, tenant_id: "another-tenant" }).valid, false);
  assert.equal(verifyReleaseEvidence(value, envelope, publicKey, { now, platform_id: "allegro-vibez" }).valid, false);
});

test("rejects tampering with the immutable release digest", () => {
  const value = packet();
  const envelope = signReleaseEvidence(value, privateKey);
  const changed = { ...value, release: { ...value.release, digest: "sha256:" + "b".repeat(64) } };
  assert.equal(verifyReleaseEvidence(changed, envelope, publicKey, { now }).reason, "packet_digest_mismatch");
});

test("rejects physical or legacy NODE01 identity labels", () => {
  for (const identity_type of ["physical", "software"]) {
    const value = packet({ node: { id: "NODE01", identity_type } });
    assert.throws(() => signReleaseEvidence(value, privateKey), /invalid release evidence packet/);
  }
});

test("rejects an EDGE route that implies public activation", () => {
  const value = packet({ edge: { ...packet().edge, public_activation: true } });
  assert.throws(() => signReleaseEvidence(value, privateKey), /invalid release evidence packet/);
});

test("rejects stale, expired and overlong evidence windows", () => {
  const stale = packet({ expires_at: new Date(now - 1).toISOString() });
  assert.equal(verifyReleaseEvidence(stale, { }, publicKey, { now }).reason, "invalid_packet");
  const long = packet({ expires_at: new Date(now + 25 * 60 * 60 * 1000).toISOString() });
  assert.throws(() => signReleaseEvidence(long, privateKey), /invalid release evidence packet/);
});

test("rejects non-FORTRESS signer identity", () => {
  const value = packet();
  const envelope = signReleaseEvidence(value, privateKey);
  assert.equal(verifyReleaseEvidence(value, { ...envelope, issuer: "HOST" }, publicKey, { now }).reason, "invalid_fortress_attestation");
});
