import assert from "node:assert/strict";
import { createSupabaseNodeAttestationStore } from "./supabase-node-attestation-store.mjs";

const unavailable = createSupabaseNodeAttestationStore({ url: "", key: "" });
assert.equal(unavailable.contract.available, false);
assert.equal((await unavailable.getChallenge({ challengeId: "x" })).reason, "supabase_attestation_store_not_configured");

const calls = [];
const fetchImpl = async (url, options = {}) => {
  calls.push({ url, options, body: JSON.parse(options.body || "{}") });
  const name = String(url).split("/").at(-1);
  const values = {
    create_node_attestation_challenge: {
      challenge_id: "challenge-1", nonce: "nonce-1", node_id: "NODE01",
      workload_id: "api", environment: "staging", release_digest: "sha256:" + "a".repeat(64),
      issued_at: "2026-12-21T10:00:00.000Z", expires_at: "2026-12-21T10:00:30.000Z", used_at: null
    },
    read_node_attestation_challenge: {
      challenge_id: "challenge-1", nonce: "nonce-1", node_id: "NODE01",
      workload_id: "api", environment: "staging", release_digest: "sha256:" + "a".repeat(64),
      issued_at: "2026-12-21T10:00:00.000Z", expires_at: "2026-12-21T10:00:30.000Z", used_at: null
    },
    get_active_node_attestation_key: {
      node_id: "NODE01", key_id: "key-1", algorithm: "Ed25519",
      public_key_pem: "public-key-only", fingerprint: "fingerprint-1", status: "active"
    },
    commit_verified_node_attestation: { ok: true, node_id: "NODE01", challenge_id: "challenge-1" }
  };
  return new Response(JSON.stringify(values[name]), {
    status: 200, headers: { "content-type": "application/json" }
  });
};
const store = createSupabaseNodeAttestationStore({
  url: "https://example.supabase.co/",
  key: "server-only-service-role-key",
  fetchImpl
});
assert.equal(store.contract.available, true);
assert.equal(store.contract.persistence, "supabase-postgres-rpc");

const challenge = {
  challengeId: "challenge-1", nonce: "nonce-1", nodeId: "NODE01",
  workloadId: "api", environment: "staging", releaseDigest: "sha256:" + "a".repeat(64),
  issuedAt: "2026-12-21T10:00:00.000Z", expiresAt: "2026-12-21T10:00:30.000Z", usedAt: null
};
const created = await store.createChallenge(challenge);
assert.equal(created.challengeId, challenge.challengeId);
assert.equal(created.contract, "izakhono.node-attestation-challenge/v1");
assert.equal(calls[0].body.p_challenge.node_id, "NODE01");
assert.equal(calls[0].url, "https://example.supabase.co/rest/v1/rpc/create_node_attestation_challenge");
assert.equal(calls[0].options.headers["content-profile"], "one");

const read = await store.getChallenge({ challengeId: "challenge-1" });
assert.equal(read.workloadId, "api");
assert.equal(read.usedAt, null);

const key = await store.getActiveNodeKey({ nodeId: "NODE01", keyId: "key-1" });
assert.equal(key.publicKeyPem, "public-key-only");
assert.equal(key.fingerprint, "fingerprint-1");
assert.equal(key.status, "active");

const attestation = {
  challengeId: "challenge-1", nodeId: "NODE01", keyId: "key-1",
  keyFingerprint: "fingerprint-1", workloadId: "api", environment: "staging",
  releaseDigest: challenge.releaseDigest, nonce: "nonce-1",
  statementDigest: "b".repeat(64), statement: { signed: true },
  evidence: { health_verified: true, security_verified: true },
  verifiedAt: "2026-12-21T10:00:05.000Z"
};
assert.equal(await store.consumeChallengeAndRecordAttestation({ attestation }), true);
const commit = calls.find(call => call.url.endsWith("/commit_verified_node_attestation"));
assert.equal(commit.body.p_attestation.challenge_id, "challenge-1");
assert.equal(commit.body.p_attestation.key_fingerprint, "fingerprint-1");
assert.deepEqual(commit.body.p_attestation.evidence, attestation.evidence);

const failedHttp = createSupabaseNodeAttestationStore({
  url: "https://example.supabase.co",
  key: "server-only-service-role-key",
  fetchImpl: async () => new Response(JSON.stringify({ message: "denied" }), { status: 503 })
});
await assert.rejects(
  failedHttp.getChallenge({ challengeId: "challenge-1" }),
  /supabase_attestation_rpc_failed/
);

const unreachable = createSupabaseNodeAttestationStore({
  url: "https://example.supabase.co",
  key: "server-only-service-role-key",
  fetchImpl: async () => { throw new Error("network unavailable"); }
});
await assert.rejects(
  unreachable.getChallenge({ challengeId: "challenge-1" }),
  /supabase_attestation_rpc_unreachable/
);

console.log("Supabase NODE01 attestation adapter contract tests passed (mocked PostgREST; no live database used).");
