function decodeSegment(segment) {
  const padded = segment.replaceAll('-', '+').replaceAll('_', '/')
    + '='.repeat((4 - segment.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeSegment(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

function readCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const item of raw.split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(item.slice(separator + 1).trim()); } catch { return ''; }
  }
  return '';
}

function tokenFromRequest(request, cookieName) {
  const authorization = request.headers.get('authorization') || '';
  if (authorization.startsWith('Bearer ')) return authorization.slice(7).trim();
  return readCookie(request, cookieName);
}

function audienceMatches(value, expected) {
  return value === expected || (Array.isArray(value) && value.includes(expected));
}

/**
 * Verifies short-lived ES256 sessions issued by IZAKHONO Registry and checked
 * against FORTRESS revocation state. This connector intentionally does not
 * accept role claims: EDU-BUILD's own user directory supplies institutional
 * roles after the identity subject and tenant have been verified.
 *
 * getJwks() returns trusted public JWKs obtained through the authenticated,
 * internal Registry key-discovery adapter. isSessionRevoked() must fail closed
 * if FORTRESS revocation state cannot be checked.
 */
export class RegistryFortressSessionVerifier {
  constructor({
    issuer,
    audience,
    getJwks,
    isSessionRevoked,
    cookieName = '__Host-edu_build_session',
    clock = () => new Date(),
    clockToleranceSeconds = 30,
    maxLifetimeSeconds = 3600,
  }) {
    if (!issuer || !audience || typeof getJwks !== 'function' || typeof isSessionRevoked !== 'function') {
      throw new TypeError('Issuer, audience, trusted JWKS provider and FORTRESS revocation checker are required.');
    }
    this.issuer = issuer;
    this.audience = audience;
    this.getJwks = getJwks;
    this.isSessionRevoked = isSessionRevoked;
    this.cookieName = cookieName;
    this.clock = clock;
    this.clockToleranceSeconds = clockToleranceSeconds;
    this.maxLifetimeSeconds = maxLifetimeSeconds;
  }

  async verifySession(request) {
    const token = tokenFromRequest(request, this.cookieName);
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || parts.some((part) => !part)) return null;

    let header;
    let claims;
    try {
      header = JSON.parse(new TextDecoder().decode(decodeSegment(parts[0])));
      claims = JSON.parse(new TextDecoder().decode(decodeSegment(parts[1])));
    } catch {
      return null;
    }
    if (header.alg !== 'ES256' || typeof header.kid !== 'string' || header.crit) return null;

    const keys = await this.getJwks();
    const jwk = Array.isArray(keys)
      ? keys.find((candidate) => candidate?.kid === header.kid && candidate?.kty === 'EC' && candidate?.crv === 'P-256')
      : null;
    if (!jwk || jwk.d) return null;

    let publicKey;
    try {
      publicKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
      const signatureValid = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        publicKey,
        decodeSegment(parts[2]),
        new TextEncoder().encode(parts[0] + '.' + parts[1]),
      );
      if (!signatureValid) return null;
    } catch {
      return null;
    }

    const nowSeconds = Math.floor(this.clock().getTime() / 1000);
    const tolerance = this.clockToleranceSeconds;
    if (
      claims.iss !== this.issuer
      || !audienceMatches(claims.aud, this.audience)
      || typeof claims.sub !== 'string' || !claims.sub.trim()
      || typeof claims.tenant_id !== 'string' || !claims.tenant_id.trim()
      || typeof claims.sid !== 'string' || !claims.sid.trim()
      || !Number.isInteger(claims.exp)
      || claims.exp <= nowSeconds - tolerance
      || (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > nowSeconds + tolerance))
      || (claims.iat !== undefined && (!Number.isInteger(claims.iat) || claims.iat > nowSeconds + tolerance))
      || (claims.iat !== undefined && claims.exp - claims.iat > this.maxLifetimeSeconds)
    ) {
      return null;
    }

    // Revocation is mandatory. An unavailable FORTRESS check is not treated as
    // "not revoked"; the exception deliberately propagates to the API's 500.
    const revoked = await this.isSessionRevoked({
      sessionId: claims.sid,
      subjectId: claims.sub,
      tenantId: claims.tenant_id,
    });
    if (revoked !== false) return null;

    return {
      active: true,
      subjectId: claims.sub,
      tenantId: claims.tenant_id,
      sessionId: claims.sid,
      expiresAt: new Date(claims.exp * 1000).toISOString(),
    };
  }
}

export function encodeRegistrySessionSegment(value) {
  return encodeSegment(value);
}
