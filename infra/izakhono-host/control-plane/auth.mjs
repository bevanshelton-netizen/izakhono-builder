import { createHmac, timingSafeEqual } from "node:crypto";

export const OPERATOR_ROLES = Object.freeze(["viewer", "operator", "admin"]);
const ISSUER = "izakhono-host";
const AUDIENCE = "izakhono-host-control-plane";
const MAX_TOKEN_LIFETIME_SECONDS = 60 * 60;
const CLOCK_SKEW_SECONDS = 30;

function decodePart(part) {
  return Buffer.from(part, "base64url").toString("utf8");
}

export function verifyOperatorToken(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) {
    return { ok: false, reason: "auth-not-configured" };
  }
  if (typeof token !== "string") return { ok: false, reason: "missing-token" };
  // Bound parsing and audit-log inputs before decoding untrusted bearer data.
  if (Buffer.byteLength(token, "utf8") > 8192) return { ok: false, reason: "invalid-token" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "invalid-token" };

  let header, claims;
  try {
    header = JSON.parse(decodePart(parts[0]));
    claims = JSON.parse(decodePart(parts[1]));
  } catch {
    return { ok: false, reason: "invalid-token" };
  }
  if (header?.alg !== "HS256" || header?.typ !== "JWT") return { ok: false, reason: "invalid-token" };

  const expected = createHmac("sha256", secret).update(parts[0] + "." + parts[1]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[2], "base64url"); } catch { return { ok: false, reason: "invalid-token" }; }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return { ok: false, reason: "invalid-token" };
  }
  if (claims?.iss !== ISSUER || claims?.aud !== AUDIENCE) return { ok: false, reason: "invalid-token" };
  if (!Number.isInteger(claims.exp) || claims.exp <= nowSeconds) return { ok: false, reason: "expired-token" };
  if (claims.exp - nowSeconds > MAX_TOKEN_LIFETIME_SECONDS) return { ok: false, reason: "invalid-token" };
  if (!Number.isInteger(claims.iat) || claims.iat > nowSeconds + CLOCK_SKEW_SECONDS ||
      claims.iat > claims.exp || claims.exp - claims.iat > MAX_TOKEN_LIFETIME_SECONDS) {
    return { ok: false, reason: "invalid-token" };
  }
  if (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > nowSeconds + CLOCK_SKEW_SECONDS || claims.nbf > claims.exp)) {
    return { ok: false, reason: "invalid-token" };
  }
  if (typeof claims.sub !== "string" || claims.sub.trim().length === 0 ||
      Buffer.byteLength(claims.sub, "utf8") > 128 || /[\u0000-\u001f\u007f]/.test(claims.sub)) {
    return { ok: false, reason: "invalid-token" };
  }
  if (!OPERATOR_ROLES.includes(claims.role)) return { ok: false, reason: "invalid-role" };
  return { ok: true, principal: { subject: claims.sub, role: claims.role } };
}

export function authorizeRole(principal, allowedRoles) {
  return Boolean(principal && Array.isArray(allowedRoles) && allowedRoles.includes(principal.role));
}

export function auditOperatorEvent(event, write = (line) => process.stderr.write(line + "\n")) {
  const record = {
    timestamp: new Date().toISOString(),
    component: "izakhono-host-control-plane",
    event: String(event.event ?? "unspecified"),
    subject: event.subject ?? null,
    role: event.role ?? null,
    route: event.route ?? null,
    outcome: String(event.outcome ?? "unknown")
  };
  write(JSON.stringify(record));
  return record;
}
