import { createHash, sign, verify } from "node:crypto";

export const RELEASE_EVIDENCE_SCHEMA = "izakhono.portfolio-release-evidence/v1";
export const FORTRESS_ISSUER = "FORTRESS";

const ID = /^[a-z0-9][a-z0-9_-]{2,79}$/i;
const DIGEST = /^sha256:[a-f0-9]{64}$/i;

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])
  ).join(",") + "}";
}

function validId(value) { return typeof value === "string" && ID.test(value); }
function validTime(value) { return typeof value === "string" && Number.isFinite(Date.parse(value)); }

export function validateReleaseEvidencePacket(packet, options = {}) {
  const errors = [];
  if (!packet || typeof packet !== "object" || Array.isArray(packet)) {
    return { valid: false, errors: ["packet must be an object"] };
  }
  if (packet.schema !== RELEASE_EVIDENCE_SCHEMA) errors.push("unsupported release evidence schema");
  if (!validId(packet.tenant_id)) errors.push("tenant_id is invalid");
  if (!validId(packet.platform_id)) errors.push("platform_id is invalid");
  if (packet.node?.id !== "NODE01" || packet.node?.identity_type !== "software-runtime") {
    errors.push("NODE01 must retain the software-runtime identity");
  }
  if (!validId(packet.execution_host?.id)) errors.push("separate execution_host.id is required");
  if (!["physical", "virtual", "container-platform"].includes(packet.execution_host?.kind)) {
    errors.push("execution_host.kind is invalid");
  }
  if (!packet.release || !validId(packet.release.id) || !DIGEST.test(packet.release.digest || "")) {
    errors.push("immutable release id and sha256 digest are required");
  }
  if (!validId(packet.host?.activation_decision_ref)) errors.push("HOST activation decision reference is required");
  if (packet.host?.decision !== "READY_FOR_TRUSTED_FINALIZATION" ||
      packet.host?.public_live !== false || packet.host?.promotion_authorized !== false) {
    errors.push("HOST must provide a ready-for-finalization, non-promoting decision");
  }
  if (!validId(packet.edge?.route_evidence_ref)) errors.push("EDGE route evidence reference is required");
  if (!validId(packet.edge?.zone_id)) errors.push("EDGE zone id is required");
  if (!validId(packet.edge?.route_id)) errors.push("EDGE route id is required");
  if (packet.edge?.route_status !== "verified" || packet.edge?.public_activation !== false) {
    errors.push("EDGE route must be verified without public activation");
  }
  if (!validTime(packet.issued_at) || !validTime(packet.expires_at)) {
    errors.push("issued_at and expires_at must be valid timestamps");
  } else {
    const issued = Date.parse(packet.issued_at);
    const expires = Date.parse(packet.expires_at);
    const now = options.now ?? Date.now();
    if (expires <= issued) errors.push("expires_at must be later than issued_at");
    if (issued > now + 60_000) errors.push("packet issue time is in the future");
    if (expires <= now) errors.push("release evidence packet has expired");
    if (expires - issued > 24 * 60 * 60 * 1000) errors.push("packet validity cannot exceed 24 hours");
  }
  if (options.tenant_id && packet.tenant_id !== options.tenant_id) errors.push("tenant scope mismatch");
  if (options.platform_id && packet.platform_id !== options.platform_id) errors.push("platform scope mismatch");
  return { valid: errors.length === 0, errors };
}

export function releaseEvidenceDigest(packet) {
  const { fortress_verification, ...unsigned } = packet || {};
  return createHash("sha256").update(canonicalJson(unsigned)).digest("hex");
}

export function signReleaseEvidence(packet, privateKey, keyId = null) {
  const validation = validateReleaseEvidencePacket(packet);
  if (!validation.valid) throw new Error("invalid release evidence packet: " + validation.errors.join("; "));
  if (keyId !== null && (typeof keyId !== "string" || !/^[a-z0-9][a-z0-9._:-]{2,127}$/i.test(keyId))) {
    throw new Error("invalid FORTRESS signing key id");
  }
  const digest = releaseEvidenceDigest(packet);
  const signingInput = keyId ? digest + ":" + keyId : digest;
  return {
    algorithm: "Ed25519",
    issuer: FORTRESS_ISSUER,
    ...(keyId ? { key_id: keyId } : {}),
    digest,
    signature: sign(null, Buffer.from(signingInput, "utf8"), privateKey).toString("base64url")
  };
}

export function verifyReleaseEvidence(packet, envelope, publicKey, options = {}) {
  const validation = validateReleaseEvidencePacket(packet, options);
  if (!validation.valid) return { valid: false, reason: "invalid_packet", errors: validation.errors };
  if (!envelope || envelope.algorithm !== "Ed25519" || envelope.issuer !== FORTRESS_ISSUER ||
      typeof envelope.digest !== "string" || typeof envelope.signature !== "string" ||
      (envelope.key_id !== undefined && (typeof envelope.key_id !== "string" || !/^[a-z0-9][a-z0-9._:-]{2,127}$/i.test(envelope.key_id)))) {
    return { valid: false, reason: "invalid_fortress_attestation" };
  }
  const digest = releaseEvidenceDigest(packet);
  if (digest !== envelope.digest) return { valid: false, reason: "packet_digest_mismatch" };
  try {
    const signingInput = envelope.key_id ? digest + ":" + envelope.key_id : digest;
    const valid = verify(null, Buffer.from(signingInput, "utf8"), publicKey, Buffer.from(envelope.signature, "base64url"));
    return {
      valid,
      reason: valid ? null : "fortress_signature_invalid",
      accepted_for_release_review: valid,
      public_live: false,
      promotion_authorized: false
    };
  } catch {
    return { valid: false, reason: "fortress_signature_invalid" };
  }
}
