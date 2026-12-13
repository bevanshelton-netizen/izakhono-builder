import crypto from 'node:crypto';

const ALLOWED_SCOPES = new Set([
  'node.read', 'workspace.read', 'workspace.write',
  'jobs.read', 'jobs.write', 'jobs.cancel'
]);
const MAX_TTL_SECONDS = 15 * 60;

function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

export function verifyScopedToken(token, {
  secret,
  nodeId,
  revokedIds = new Set(),
  now = Math.floor(Date.now() / 1000)
} = {}) {
  if (!secret || Buffer.byteLength(secret) < 32 || !nodeId || typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const unsigned = parts.slice(0, 2).join('.');
  const expected = crypto.createHmac('sha256', secret).update(unsigned).digest('base64url');
  if (!safeEqual(parts[2], expected)) return null;
  let claims;
  try { claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); }
  catch { return null; }
  if (!claims || claims.aud !== 'node01-sw' || claims.sub !== nodeId ||
      typeof claims.jti !== 'string' || claims.jti.length < 12 || revokedIds.has(claims.jti) ||
      !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) ||
      claims.iat > now + 30 || claims.exp <= now ||
      claims.exp <= claims.iat || claims.exp - claims.iat > MAX_TTL_SECONDS ||
      !Array.isArray(claims.scopes) || claims.scopes.length === 0 ||
      claims.scopes.some(scope => !ALLOWED_SCOPES.has(scope))) return null;
  return new Set(claims.scopes);
}

export function hasScope(scopes, required) {
  return scopes instanceof Set && scopes.has(required);
}
