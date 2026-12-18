import { createHash, sign, verify } from "node:crypto";

const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const ID = /^[a-z0-9][a-z0-9_-]{2,63}$/i;

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])
  ).join(",") + "}";
}

export function validateEdgeConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return { valid: false, errors: ["config must be an object"] };
  }
  if (config.schemaVersion !== 1) errors.push("schemaVersion must be 1");
  if (!Number.isSafeInteger(config.revision) || config.revision < 1) errors.push("revision must be a positive safe integer");
  if (typeof config.tenantId !== "string" || !ID.test(config.tenantId)) errors.push("tenantId is invalid");
  if (typeof config.zone !== "string" || !HOSTNAME.test(config.zone)) errors.push("zone must be a fully-qualified domain name");
  if (typeof config.createdAt !== "string" || Number.isNaN(Date.parse(config.createdAt))) errors.push("createdAt must be a valid timestamp");
  if (!Array.isArray(config.routes) || config.routes.length === 0) errors.push("routes must contain at least one route");

  const seen = new Set();
  for (const [index, route] of (Array.isArray(config.routes) ? config.routes : []).entries()) {
    if (!route || typeof route !== "object" || Array.isArray(route)) {
      errors.push(`routes[${index}] must be an object`);
      continue;
    }
    if (typeof route.hostname !== "string" || !HOSTNAME.test(route.hostname)) {
      errors.push(`routes[${index}].hostname is invalid`);
    } else {
      const hostname = route.hostname.toLowerCase();
      if (hostname !== config.zone?.toLowerCase() && !hostname.endsWith("." + config.zone?.toLowerCase())) {
        errors.push(`routes[${index}].hostname must belong to the configured zone`);
      }
      if (seen.has(hostname)) errors.push(`routes[${index}].hostname is duplicated`);
      seen.add(hostname);
    }
    let origin;
    try { origin = new URL(route.origin); } catch { origin = null; }
    if (!origin || origin.protocol !== "https:" || !origin.hostname) {
      errors.push(`routes[${index}].origin must be an HTTPS origin URL`);
    }
    if (typeof route.wafPolicyId !== "string" || !ID.test(route.wafPolicyId)) {
      errors.push(`routes[${index}].wafPolicyId is invalid`);
    }
    if (!["bypass", "static-only", "public-cache"].includes(route.cacheMode)) {
      errors.push(`routes[${index}].cacheMode is invalid`);
    }
  }

  if (config.providers !== undefined) {
    if (!config.providers || typeof config.providers !== "object" || Array.isArray(config.providers)) {
      errors.push("providers must be an adapter map");
    } else {
      for (const [name, adapter] of Object.entries(config.providers)) {
        if (!/^[a-z][a-z0-9_-]{1,40}$/i.test(name) || typeof adapter !== "string" || !adapter.trim()) {
          errors.push("provider adapters must have valid names and non-empty adapter identifiers");
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function configDigest(config) {
  const result = validateEdgeConfig(config);
  if (!result.valid) throw new Error("invalid edge config: " + result.errors.join("; "));
  return createHash("sha256").update(canonicalJson(config)).digest("hex");
}

export function signEdgeConfig(config, privateKey) {
  const digest = configDigest(config);
  const signature = sign(null, Buffer.from(digest, "hex"), privateKey).toString("base64url");
  return { algorithm: "Ed25519", digest, signature };
}

export function verifyEdgeConfig(config, envelope, publicKey) {
  try {
    if (!envelope || envelope.algorithm !== "Ed25519" || typeof envelope.digest !== "string" || typeof envelope.signature !== "string") {
      return { valid: false, reason: "signature envelope is invalid" };
    }
    const digest = configDigest(config);
    if (digest !== envelope.digest) return { valid: false, reason: "configuration digest mismatch" };
    const valid = verify(null, Buffer.from(digest, "hex"), publicKey, Buffer.from(envelope.signature, "base64url"));
    return { valid, reason: valid ? null : "signature verification failed" };
  } catch (error) {
    return { valid: false, reason: error instanceof Error ? error.message : "verification failed" };
  }
}
