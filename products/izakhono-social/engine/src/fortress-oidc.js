import { createPublicKey, verify as verifySignature } from 'node:crypto';

const jwksCache = new Map();
const PRIVATE_JWK_FIELDS = ['d','p','q','dp','dq','qi','oth'];

export class FortressOidcError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = 'FortressOidcError';
    this.code = code;
    this.status = status;
  }
}

function invalid(message = 'Invalid FORTRESS access token') {
  return new FortressOidcError('invalid_token', 401, message);
}

function unavailable(message = 'FORTRESS identity provider is unavailable') {
  return new FortressOidcError('provider_unavailable', 503, message);
}

function decodePart(part) {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
}

async function loadJwks(url, fetchImpl, force = false) {
  const cached = jwksCache.get(url);
  if (!force && cached && cached.expiresAt > Date.now()) return cached.keys;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw unavailable('Could not reach the configured FORTRESS JWKS endpoint');
  }
  if (!response?.ok) throw unavailable('FORTRESS JWKS endpoint returned an unsuccessful response');
  let document;
  try {
    document = await response.json();
  } catch {
    throw unavailable('FORTRESS JWKS response was not valid JSON');
  }
  if (!Array.isArray(document?.keys) || document.keys.length < 1 || document.keys.length > 20) {
    throw unavailable('FORTRESS JWKS document has no usable key set');
  }
  const keys = new Map();
  for (const jwk of document.keys) {
    if (!jwk || jwk.kty !== 'RSA' || jwk.use !== 'sig' || jwk.alg !== 'RS256'
      || typeof jwk.kid !== 'string' || !jwk.kid || typeof jwk.n !== 'string' || typeof jwk.e !== 'string'
      || PRIVATE_JWK_FIELDS.some(field => Object.hasOwn(jwk, field))) {
      continue;
    }
    keys.set(jwk.kid, jwk);
  }
  if (!keys.size) throw unavailable('FORTRESS JWKS contains no valid public RS256 signing keys');
  jwksCache.set(url, { keys, expiresAt: Date.now() + 60_000 });
  return keys;
}

function audienceMatches(actual, expected) {
  return actual === expected || (Array.isArray(actual) && actual.includes(expected));
}

export async function verifyFortressAccessToken(token, options = {}) {
  const issuer = String(options.issuer || '').replace(/\/$/, '');
  const audience = String(options.audience || '');
  const clientId = String(options.clientId || '');
  const jwksUrl = String(options.jwksUrl || (issuer ? issuer + '/.well-known/jwks.json' : ''));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = Number.isInteger(options.now) ? options.now : Math.floor(Date.now() / 1000);
  const skew = Number.isInteger(options.clockSkewSeconds) ? Math.min(Math.max(options.clockSkewSeconds, 0), 120) : 30;
  const maxAuthAge = Number.isInteger(options.maxAuthAgeSeconds) ? Math.min(Math.max(options.maxAuthAgeSeconds, 60), 1800) : 600;
  if (!issuer || !audience || !clientId || !jwksUrl || typeof fetchImpl !== 'function') {
    throw unavailable('FORTRESS OIDC issuer, audience, client ID and JWKS URL must be configured');
  }
  try {
    const issuerUrl = new URL(issuer);
    const jwksEndpoint = new URL(jwksUrl);
    if (issuerUrl.protocol !== 'https:' || issuerUrl.username || issuerUrl.password || issuerUrl.search || issuerUrl.hash
      || jwksEndpoint.protocol !== 'https:' || jwksEndpoint.username || jwksEndpoint.password || jwksEndpoint.hash) {
      throw new Error('HTTPS issuer/JWKS URL required');
    }
  } catch {
    throw unavailable('FORTRESS issuer and JWKS endpoints must be valid HTTPS URLs');
  }
  if (typeof token !== 'string' || token.length < 40 || token.length > 8192) throw invalid();
  const parts = token.split('.');
  if (parts.length !== 3) throw invalid();
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== 'RS256' || header.typ !== 'JWT' || typeof header.kid !== 'string' || !header.kid) {
    throw invalid('FORTRESS access token must use a known RS256 key');
  }
  if (claims.iss !== issuer || !audienceMatches(claims.aud, audience) || claims.client_id !== clientId
    || claims.token_use !== 'access' || typeof claims.sub !== 'string' || !claims.sub
    || typeof claims.jti !== 'string' || !claims.jti
    || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp)
    || claims.iat > now + skew || claims.exp + skew < now || claims.exp <= claims.iat
    || claims.exp - claims.iat > 600
    || (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > now + skew))) {
    throw invalid('FORTRESS issuer, audience, client, subject or token lifetime validation failed');
  }
  if (!Number.isInteger(claims.auth_time) || claims.auth_time > now + skew || now - claims.auth_time > maxAuthAge) {
    throw invalid('A fresh privileged MFA authentication is required');
  }
  if (claims.acr !== 'urn:fortress:loa:2' || !Array.isArray(claims.amr) || !claims.amr.includes('otp')) {
    throw invalid('FORTRESS token does not meet the required OTP assurance level');
  }
  if (typeof claims.scope !== 'string') throw invalid('FORTRESS token has no scope claim');

  let keys = await loadJwks(jwksUrl, fetchImpl);
  let jwk = keys.get(header.kid);
  if (!jwk) {
    keys = await loadJwks(jwksUrl, fetchImpl, true);
    jwk = keys.get(header.kid);
  }
  if (!jwk) throw invalid('FORTRESS signing key ID is unknown or retired');

  let publicKey;
  try {
    publicKey = createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
  } catch {
    throw unavailable('FORTRESS JWKS public key could not be imported');
  }
  let signatureValid = false;
  try {
    signatureValid = verifySignature('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), publicKey, Buffer.from(parts[2], 'base64url'));
  } catch {
    throw invalid();
  }
  if (!signatureValid) throw invalid('FORTRESS access-token signature is invalid');

  return {
    issuer,
    subject: claims.sub,
    principal: issuer + '|' + claims.sub,
    tokenId: claims.jti,
    clientId: claims.client_id,
    audience,
    scopes: claims.scope.split(/\s+/).filter(Boolean),
    authTime: claims.auth_time,
    authenticationMethods: claims.amr,
    assurance: claims.acr,
    expiresAt: claims.exp,
  };
}


export async function verifyFortressReviewerToken(token, permission, options = {}) {
  const identity = await verifyFortressAccessToken(token, options);
  const requiredScope = permission === 'appeal-queue'
    ? 'connecta.appeals.read'
    : permission === 'appeal-decision'
      ? 'connecta.appeals.decide'
      : null;
  if (!requiredScope) throw new FortressOidcError('invalid_permission', 500, 'Unknown CONNECTA appeal reviewer permission');
  if (!identity.scopes.includes(requiredScope)) {
    throw new FortressOidcError('insufficient_scope', 403, 'FORTRESS reviewer scope is not granted');
  }
  return identity;
}


export async function verifyFortressIdToken(token, options = {}) {
  const issuer = String(options.issuer || '').replace(/\/$/, '');
  const clientId = String(options.clientId || '');
  const nonce = String(options.nonce || '');
  const jwksUrl = String(options.jwksUrl || (issuer ? issuer + '/.well-known/jwks.json' : ''));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = Number.isInteger(options.now) ? options.now : Math.floor(Date.now() / 1000);
  const skew = Number.isInteger(options.clockSkewSeconds) ? Math.min(Math.max(options.clockSkewSeconds, 0), 120) : 30;
  const maxAuthAge = Number.isInteger(options.maxAuthAgeSeconds) ? Math.min(Math.max(options.maxAuthAgeSeconds, 60), 1800) : 600;
  if (!issuer || !clientId || !nonce || !jwksUrl || typeof fetchImpl !== 'function') {
    throw unavailable('FORTRESS OIDC issuer, client ID, nonce and JWKS URL must be configured');
  }
  try {
    const issuerUrl = new URL(issuer);
    const jwksEndpoint = new URL(jwksUrl);
    if (issuerUrl.protocol !== 'https:' || issuerUrl.username || issuerUrl.password || issuerUrl.search || issuerUrl.hash
      || jwksEndpoint.protocol !== 'https:' || jwksEndpoint.username || jwksEndpoint.password || jwksEndpoint.hash) {
      throw new Error('HTTPS issuer/JWKS URL required');
    }
  } catch {
    throw unavailable('FORTRESS issuer and JWKS endpoints must be valid HTTPS URLs');
  }
  if (typeof token !== 'string' || token.length < 40 || token.length > 8192) throw invalid();
  const parts = token.split('.');
  if (parts.length !== 3) throw invalid();
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== 'RS256' || header.typ !== 'JWT' || typeof header.kid !== 'string' || !header.kid) throw invalid();
  if (claims.iss !== issuer || !audienceMatches(claims.aud, clientId) || claims.nonce !== nonce
    || typeof claims.sub !== 'string' || !claims.sub || typeof claims.jti !== 'string' || !claims.jti
    || !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp)
    || claims.iat > now + skew || claims.exp + skew < now || claims.exp <= claims.iat
    || claims.exp - claims.iat > 600) throw invalid('FORTRESS ID token issuer, audience, nonce or lifetime validation failed');
  if (!Number.isInteger(claims.auth_time) || claims.auth_time > now + skew || now - claims.auth_time > maxAuthAge
    || claims.acr !== 'urn:fortress:loa:2' || !Array.isArray(claims.amr) || !claims.amr.includes('otp')) {
    throw invalid('FORTRESS ID token does not meet fresh OTP assurance');
  }
  let keys = await loadJwks(jwksUrl, fetchImpl);
  let jwk = keys.get(header.kid);
  if (!jwk) {
    keys = await loadJwks(jwksUrl, fetchImpl, true);
    jwk = keys.get(header.kid);
  }
  if (!jwk) throw invalid('FORTRESS signing key ID is unknown or retired');
  let publicKey;
  try {
    publicKey = createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
  } catch {
    throw unavailable('FORTRESS JWKS public key could not be imported');
  }
  let signatureValid = false;
  try {
    signatureValid = verifySignature('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), publicKey, Buffer.from(parts[2], 'base64url'));
  } catch {
    throw invalid();
  }
  if (!signatureValid) throw invalid('FORTRESS ID-token signature is invalid');
  return { issuer, subject: claims.sub, nonce: claims.nonce, authTime: claims.auth_time, authenticationMethods: claims.amr, assurance: claims.acr };
}


export async function verifyFortressLiveSession(token, identity, options = {}) {
  const issuer = String(options.issuer || '').replace(/\/$/, '');
  const userInfoUrl = String(options.userInfoUrl || (issuer ? issuer + '/oauth/userinfo' : ''));
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (!issuer || !userInfoUrl || typeof fetchImpl !== 'function') {
    throw unavailable('FORTRESS userinfo endpoint is not configured');
  }
  try {
    const issuerUrl = new URL(issuer);
    const endpoint = new URL(userInfoUrl);
    if (issuerUrl.protocol !== 'https:' || endpoint.protocol !== 'https:' || issuerUrl.username || issuerUrl.password
      || endpoint.username || endpoint.password || endpoint.hash) throw new Error('HTTPS required');
  } catch {
    throw unavailable('FORTRESS issuer and userinfo endpoints must be valid HTTPS URLs');
  }
  let response;
  try {
    response = await fetchImpl(userInfoUrl, {
      method: 'GET',
      headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw unavailable('FORTRESS live session verification could not reach userinfo');
  }
  if (response.status === 401 || response.status === 403) throw invalid('FORTRESS session or reviewer scope has been revoked');
  if (response.status === 429 || !response.ok) throw unavailable('FORTRESS live session verification is unavailable');
  let userInfo;
  try { userInfo = await response.json(); } catch { throw unavailable('FORTRESS userinfo response was invalid'); }
  if (!userInfo || typeof userInfo.sub !== 'string' || userInfo.sub !== identity.subject) {
    throw invalid('FORTRESS live subject does not match the signed access token');
  }
  return userInfo;
}

export function clearFortressJwksCacheForTests() {
  jwksCache.clear();
}
