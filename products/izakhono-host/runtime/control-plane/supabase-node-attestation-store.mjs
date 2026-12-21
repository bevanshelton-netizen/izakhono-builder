const CHALLENGE_CONTRACT = "izakhono.node-attestation-challenge/v1";

function cleanBase(value) {
  return String(value || "").trim().replace(/\\/+$/, "");
}
function row(value) {
  if (Array.isArray(value)) return value[0] || null;
  return value && typeof value === "object" ? value : null;
}
function mapChallenge(value) {
  const r = row(value);
  if (!r) return null;
  return {
    contract: CHALLENGE_CONTRACT,
    challengeId: r.challenge_id,
    nonce: r.nonce,
    nodeId: r.node_id,
    workloadId: r.workload_id,
    environment: r.environment,
    releaseDigest: r.release_digest,
    issuedAt: r.issued_at,
    expiresAt: r.expires_at,
    usedAt: r.used_at ?? null
  };
}
function mapKey(value) {
  const r = row(value);
  if (!r) return null;
  return {
    nodeId: r.node_id,
    keyId: r.key_id,
    algorithm: r.algorithm,
    publicKeyPem: r.public_key_pem,
    fingerprint: r.fingerprint,
    status: r.status
  };
}

/**
 * Supabase/PostgREST adapter for the NODE01 attestation service.
 * Inject a service-role key and fetch implementation from the trusted
 * server-side runtime. Never expose the service-role key to a browser/client.
 * The commit RPC must be installed from the separately reviewed SQL proposal.
 */
export function createSupabaseNodeAttestationStore({
  url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_SERVICE_ROLE_KEY,
  schema = "one",
  fetchImpl = globalThis.fetch
} = {}) {
  const base = cleanBase(url);
  const secret = String(key || "").trim();
  const available = Boolean(base && secret && typeof fetchImpl === "function");

  async function rpc(name, args) {
    if (!available) return { ok: false, reason: "supabase_attestation_store_not_configured" };
    try {
      const response = await fetchImpl(`${base}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: {
          accept: "application/json",
          apikey: secret,
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
          "accept-profile": schema,
          "content-profile": schema
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(5000)
      });
      const bodyText = await response.text();
      let body = null;
      if (bodyText) {
        try { body = JSON.parse(bodyText); } catch { body = null; }
      }
      return response.ok
        ? { ok: true, body }
        : { ok: false, reason: "supabase_attestation_rpc_failed", status: response.status, body };
    } catch (error) {
      return { ok: false, reason: "supabase_attestation_rpc_unreachable", error: error?.message || String(error) };
    }
  }

  return {
    contract: {
      available,
      persistence: "supabase-postgres-rpc",
      schema,
      sideEffects: "explicit_adapter_only",
      secretConfigured: Boolean(secret)
    },
    async createChallenge(challenge) {
      const result = await rpc("create_node_attestation_challenge", {
        p_challenge: {
          challenge_id: challenge.challengeId,
          nonce: challenge.nonce,
          node_id: challenge.nodeId,
          workload_id: challenge.workloadId,
          environment: challenge.environment,
          release_digest: challenge.releaseDigest,
          issued_at: challenge.issuedAt,
          expires_at: challenge.expiresAt
        }
      });
      if (!result.ok) throw new Error(result.reason);
      return mapChallenge(result.body);
    },
    async getChallenge({ challengeId }) {
      const result = await rpc("read_node_attestation_challenge", { p_challenge_id: challengeId });
      if (!result.ok) throw new Error(result.reason);
      return mapChallenge(result.body);
    },
    async getActiveNodeKey({ nodeId, keyId }) {
      const result = await rpc("get_active_node_attestation_key", {
        p_node_id: nodeId,
        p_key_id: keyId
      });
      if (!result.ok) throw new Error(result.reason);
      return mapKey(result.body);
    },
    async consumeChallengeAndRecordAttestation({ attestation }) {
      const result = await rpc("commit_verified_node_attestation", {
        p_attestation: {
          challenge_id: attestation.challengeId,
          node_id: attestation.nodeId,
          key_id: attestation.keyId,
          key_fingerprint: attestation.keyFingerprint,
          workload_id: attestation.workloadId,
          environment: attestation.environment,
          release_digest: attestation.releaseDigest,
          nonce: attestation.nonce,
          statement_digest: attestation.statementDigest,
          statement: attestation.statement,
          evidence: attestation.evidence,
          verified_at: attestation.verifiedAt
        }
      });
      return result.ok && result.body?.ok === true;
    }
  };
}
