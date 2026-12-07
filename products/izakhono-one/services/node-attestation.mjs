import { createHash, createPublicKey, randomBytes, randomUUID, verify as verifySignature } from 'node:crypto';

function isoNow(clock) { return new Date(clock()).toISOString(); }
function canonicalValue(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('non_finite_number_not_canonical');
    return value;
  }
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) throw new TypeError('non_plain_object_not_canonical');
    const output = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) throw new TypeError('undefined_value_not_canonical');
      output[key] = canonicalValue(value[key]);
    }
    return output;
  }
  throw new TypeError('unsupported_canonical_value');
}

export function canonicalizeAttestationStatement(statement) {
  return JSON.stringify(canonicalValue(statement));
}

function digestStatement(statement) {
  return createHash('sha256').update(canonicalizeAttestationStatement(statement), 'utf8').digest('hex');
}

function bindingMatches(statement, challenge) {
  return statement?.protocol_version === 1
    && statement?.algorithm === 'Ed25519'
    && statement?.challenge_id === challenge.challenge_id
    && statement?.nonce === challenge.nonce
    && statement?.node_id === challenge.node_id
    && statement?.workload_id === challenge.workload_id
    && statement?.environment === challenge.environment
    && statement?.release_digest === challenge.release_digest
    && Number.isFinite(Date.parse(statement?.expires_at || ''))
    && Number.isFinite(Date.parse(challenge?.expires_at || ''))
    && Date.parse(statement.expires_at) === Date.parse(challenge.expires_at)
    && typeof statement?.key_id === 'string'
    && statement.key_id.length > 0;
}

export function createNodeAttestationService({
  store,
  evidenceVerifier,
  clock = () => Date.now(),
  challengeTtlMs = 60_000,
  authorizeOwner = principal => Boolean(principal?.authenticated === true && principal?.verified === true && principal?.session_verified === true && principal?.role === 'owner' && String(principal?.id || '').trim())
} = {}) {
  if (!store) throw new TypeError('attestation_store_required');
  const ttl = Math.min(Math.max(Number(challengeTtlMs) || 60_000, 1_000), 60_000);

  async function createChallenge({ principal, node_id, workload_id, environment, release_digest } = {}) {
    if (!authorizeOwner(principal)) return { ok: false, status: 401, reason: 'owner_authorization_required' };
    const nodeId = String(node_id || '').trim();
    const workloadId = String(workload_id || '').trim();
    const env = String(environment || '').trim();
    const releaseDigest = String(release_digest || '').trim();
    if (!nodeId || !workloadId || !env || !/^sha256:[a-f0-9]{64}$/i.test(releaseDigest)) {
      return { ok: false, status: 400, reason: 'node_workload_environment_and_sha256_release_digest_required' };
    }
    if (typeof store.createChallenge !== 'function') return { ok: false, status: 503, reason: 'durable_challenge_store_unavailable' };
    const issuedAt = clock();
    const challenge = {
      challenge_id: randomUUID(),
      nonce: randomBytes(32).toString('base64url'),
      node_id: nodeId,
      created_by: String(principal.id || '').trim(),
      workload_id: workloadId,
      environment: env,
      release_digest: releaseDigest,
      issued_at: new Date(issuedAt).toISOString(),
      expires_at: new Date(issuedAt + ttl).toISOString()
    };
    try {
      const saved = await store.createChallenge(challenge);
      if (!saved?.ok) return { ok: false, status: 503, reason: saved?.reason || 'challenge_persistence_failed' };
      return { ok: true, challenge };
    } catch {
      return { ok: false, status: 503, reason: 'challenge_persistence_failed' };
    }
  }

  async function submitAttestation({ challenge_id, statement, signature } = {}) {
    if (typeof store.readChallenge !== 'function' || typeof store.getActiveNodeKey !== 'function' || typeof store.commitVerifiedAttestation !== 'function') {
      return { ok: false, status: 503, reason: 'durable_attestation_store_unavailable' };
    }
    let challengeResult;
    try { challengeResult = await store.readChallenge(String(challenge_id || '')); } catch {
      return { ok: false, status: 503, reason: 'challenge_lookup_failed' };
    }
    if (!challengeResult?.ok) return { ok: false, status: 503, reason: challengeResult?.reason || 'challenge_lookup_failed' };
    const challenge = challengeResult.challenge;
    if (!challenge) return { ok: false, status: 404, reason: 'challenge_not_found' };
    if (challenge.used_at) return { ok: false, status: 409, reason: 'challenge_already_consumed' };
    const nowMs = clock();
    const expiry = Date.parse(challenge.expires_at || '');
    if (!Number.isFinite(expiry) || expiry <= nowMs) return { ok: false, status: 409, reason: 'challenge_expired' };
    if (!bindingMatches(statement, challenge)) return { ok: false, status: 400, reason: 'attestation_challenge_binding_mismatch' };
    const statementTime = Date.parse(statement.created_at || '');
    const challengeStart = Date.parse(challenge.issued_at || '');
    if (!Number.isFinite(statementTime) || !Number.isFinite(challengeStart) || statementTime < challengeStart - 5000 || statementTime > Math.min(expiry, nowMs + 5000)) return { ok: false, status: 400, reason: 'attestation_timestamp_invalid' };
    if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(signature)) return { ok: false, status: 400, reason: 'invalid_ed25519_signature_encoding' };

    let keyResult;
    try { keyResult = await store.getActiveNodeKey(challenge.node_id, statement.key_id); } catch {
      return { ok: false, status: 503, reason: 'node_key_lookup_failed' };
    }
    if (!keyResult?.ok) return { ok: false, status: 503, reason: keyResult?.reason || 'node_key_lookup_failed' };
    const key = keyResult.key;
    if (!key || key.active !== true || !key.public_key_pem || !key.fingerprint) return { ok: false, status: 403, reason: 'active_owner_enrolled_node_key_required' };

    let verified = false;
    let statementBytes;
    try {
      const publicKey = createPublicKey(key.public_key_pem);
      if (publicKey.asymmetricKeyType !== 'ed25519') return { ok: false, status: 400, reason: 'registered_key_must_be_ed25519' };
      statementBytes = Buffer.from(canonicalizeAttestationStatement(statement), 'utf8');
      verified = verifySignature(null, statementBytes, publicKey, Buffer.from(signature, 'base64url'));
    } catch {
      return { ok: false, status: 400, reason: 'attestation_signature_or_statement_invalid' };
    }
    if (!verified) return { ok: false, status: 403, reason: 'attestation_signature_invalid' };

    if (!evidenceVerifier || typeof evidenceVerifier.verify !== 'function') {
      return { ok: false, status: 503, reason: 'independent_evidence_verifier_unavailable' };
    }
    let evidence;
    try { evidence = await evidenceVerifier.verify({ statement, challenge, key }); } catch {
      return { ok: false, status: 503, reason: 'independent_evidence_verification_failed' };
    }
    if (evidence?.ok !== true) {
      return { ok: false, status: 409, reason: evidence?.reason || 'independent_evidence_verification_failed' };
    }
    if (evidence.health_verified !== true || evidence.security_verified !== true) {
      return { ok: false, status: 409, reason: 'independent_health_and_security_evidence_required' };
    }

    const verifiedAt = isoNow(clock);
    const commit = {
      challenge_id: challenge.challenge_id,
      nonce: challenge.nonce,
      node_id: challenge.node_id,
      workload_id: challenge.workload_id,
      environment: challenge.environment,
      release_digest: challenge.release_digest,
      key_id: statement.key_id,
      key_fingerprint: key.fingerprint,
      statement_digest: digestStatement(statement),
      statement,
      evidence: {
        health_verified: true,
        security_verified: true,
        evidence_reference: evidence.evidence_reference || null,
        verifier: evidence.verifier || 'independent-evidence-verifier',
        provider_evidence_digest: evidence.provider_evidence_digest || null
      },
      verified_at: verifiedAt
    };
    let committed;
    try { committed = await store.commitVerifiedAttestation(commit); } catch {
      return { ok: false, status: 503, reason: 'atomic_attestation_commit_failed' };
    }
    if (!committed?.ok) return { ok: false, status: committed?.status || 503, reason: committed?.reason || 'atomic_attestation_commit_failed' };
    return { ok: true, attestation: { node_id: challenge.node_id, workload_id: challenge.workload_id, release_digest: challenge.release_digest, key_fingerprint: key.fingerprint, statement_digest: commit.statement_digest, verified_at: verifiedAt, health_verified: true, security_verified: true } };
  }

  return { createChallenge, submitAttestation, contract: { algorithm: 'Ed25519', challenge_ttl_max_ms: ttl, durable_store_required: true, independent_evidence_required: true, readiness_commit: 'atomic' } };
}
