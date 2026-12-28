import { createPublicKey, verify as verifySignature } from 'node:crypto';

export function parseJwks(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.keys(parsed).length) {
    throw new Error('FORTRESS_JWKS_JSON_INVALID');
  }
  const out = Object.create(null);
  for (const [kid, pem] of Object.entries(parsed)) {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(kid) || typeof pem !== 'string' || !pem.includes('BEGIN PUBLIC KEY')) {
      throw new Error('FORTRESS_JWKS_JSON_INVALID');
    }
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('FORTRESS_SIGNING_KEY_MUST_BE_ED25519');
    out[kid] = key;
  }
  return Object.freeze(out);
}

function decodeJson(value) {
  const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('INVALID_TOKEN');
  return parsed;
}
function audienceMatches(value, expected) {
  return value === expected || (Array.isArray(value) && value.includes(expected));
}

export function verifyEd25519Jwt(token, jwks, issuer, audience, { clock = () => Date.now(), maxLifetimeSeconds = 900 } = {}) {
  if (typeof token !== 'string' || token.length > 16_384) return null;
  try {
    const [encodedHeader, encodedClaims, encodedSignature, extra] = token.split('.');
    if (!encodedHeader || !encodedClaims || !encodedSignature || extra !== undefined) return null;
    const header = decodeJson(encodedHeader);
    const claims = decodeJson(encodedClaims);
    if (header.alg !== 'EdDSA' || typeof header.kid !== 'string') return null;
    if (!Object.hasOwn(jwks, header.kid)) return null;
    const key = jwks[header.kid];
    if (!key) return null;
    const signature = Buffer.from(encodedSignature, 'base64url');
    const signed = Buffer.from(encodedHeader + '.' + encodedClaims, 'utf8');
    if (!verifySignature(null, signed, key, signature)) return null;
    const now = Math.floor(clock() / 1000);
    if (claims.iss !== issuer || !audienceMatches(claims.aud, audience)) return null;
    if (!Number.isInteger(claims.exp) || claims.exp <= now || claims.exp > now + maxLifetimeSeconds) return null;
    if (!Number.isInteger(claims.iat) || claims.iat > now + 30 || claims.iat < now - maxLifetimeSeconds) return null;
    if (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > now + 30)) return null;
    return claims;
  } catch {
    return null;
  }
}

export function createEd25519SessionResolver({ jwks, issuer, audience, clock = () => Date.now(), isRevoked = async () => false }) {
  if (!jwks || !issuer || !audience) throw new Error('FORTRESS_SESSION_VERIFIER_CONFIGURATION_REQUIRED');
  return {
    async resolve(request) {
      const authorization = request.headers.get('authorization') || '';
      if (!authorization.startsWith('Bearer ')) return null;
      const claims = verifyEd25519Jwt(authorization.slice(7), jwks, issuer, audience, { clock, maxLifetimeSeconds: 900 });
      if (!claims || claims.active !== true || typeof claims.jti !== 'string' || !claims.jti.trim() ||
          typeof claims.sub !== 'string' || !claims.sub.trim() || typeof claims.tenant_id !== 'string' ||
          !claims.tenant_id.trim() || !['OWNER', 'SECURITY_ADMIN', 'ANALYST', 'VIEWER'].includes(claims.role)) return null;
      if (claims.sub.length > 200 || claims.tenant_id.length > 200 || claims.jti.length > 200) return null;
      try { if (await isRevoked(claims.jti, claims.tenant_id)) return null; }
      catch { return null; }
      return { id: claims.sub, tenantId: claims.tenant_id, role: claims.role, active: true };
    },
  };
}
