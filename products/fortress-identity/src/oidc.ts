import type { D1Database } from './worker';

type OidcEnv = {
  DB: D1Database;
  FORTRESS_SESSION_HMAC_SECRET: string;
  FORTRESS_SESSION_ISSUER?: string;
  FORTRESS_SESSION_AUDIENCE?: string;
  FORTRESS_OIDC_ISSUER?: string;
  FORTRESS_OIDC_KEYSET_JSON?: string;
};

type KeyRecord = {
  kid: string;
  status: 'active' | 'retiring' | 'revoked';
  privateJwk?: JsonWebKey;
  publicJwk: JsonWebKey;
  publishUntil?: number;
};
type KeySet = { activeKid: string; keys: KeyRecord[] };
type Client = {
  client_id: string; client_name: string; client_secret_hash: string; audience: string;
  redirect_uris_json: string; allowed_scopes_json: string; require_mfa: number; enabled: number;
};
type Principal = { id: string; tenant_id: string; email: string; display_name: string; role: string; active: number };
type Session = { principal: Principal; mfa_verified_at: number | null; mfa_amr_json: string };
const te = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(Array.from(b, x => String.fromCharCode(x)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
const sha256 = async (s: string) => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s))));
function constantTimeEqual(a:string,b:string){if(a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;}
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', pragma: 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } });
const formError = (error: string, status = 400) => json({ error }, status);
const nowSeconds = () => Math.floor(Date.now() / 1000);
function cookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at >= 0 && part.slice(0, at).trim() === name) return decodeURIComponent(part.slice(at + 1).trim());
  }
  return null;
}
function issuer(env: OidcEnv): string {
  const value = env.FORTRESS_OIDC_ISSUER || '';
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw new Error('FORTRESS_OIDC_ISSUER must be a canonical HTTPS origin');
  return value.replace(/\/$/, '');
}
function keySet(env: OidcEnv): KeySet {
  if (!env.FORTRESS_OIDC_KEYSET_JSON) throw new Error('OIDC signing keyset is not configured');
  const value = JSON.parse(env.FORTRESS_OIDC_KEYSET_JSON) as KeySet;
  if (!value || typeof value.activeKid !== 'string' || !Array.isArray(value.keys) || value.keys.length < 1) throw new Error('Invalid OIDC signing keyset');
  const ids = new Set<string>();
  for (const k of value.keys) {
    if (!k.kid || ids.has(k.kid) || !['active', 'retiring', 'revoked'].includes(k.status) || k.publicJwk?.kty !== 'RSA' || typeof k.publicJwk.n !== 'string' || typeof k.publicJwk.e !== 'string') throw new Error('Invalid OIDC public key metadata');
    ids.add(k.kid);
  }
  const active = value.keys.filter(k => k.kid === value.activeKid && k.status === 'active' && k.privateJwk?.kty === 'RSA');
  if (active.length !== 1) throw new Error('Exactly one active private RS256 key is required');
  return value;
}
function publicJwk(k: KeyRecord) {
  return { kty: 'RSA', n: k.publicJwk.n, e: k.publicJwk.e, kid: k.kid, use: 'sig', alg: 'RS256', key_ops: ['verify'] };
}
async function signJwt(env: OidcEnv, claims: Record<string, unknown>): Promise<string> {
  const set = keySet(env), k = set.keys.find(x => x.kid === set.activeKid)!;
  const privateKey = await crypto.subtle.importKey('jwk', k.privateJwk!, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const head = b64u(te.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: k.kid })));
  const body = b64u(te.encode(JSON.stringify(claims)));
  const input = head + '.' + body;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, te.encode(input));
  return input + '.' + b64u(new Uint8Array(sig));
}
async function verifyJwt(env: OidcEnv, token: string, expectedAudience: string): Promise<Record<string, any> | null> {
  if (token.length > 16384) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(unb64u(parts[0]))) as { alg?: string; typ?: string; kid?: string };
    const claims = JSON.parse(new TextDecoder().decode(unb64u(parts[1]))) as Record<string, any>;
    if (header.alg !== 'RS256' || header.typ !== 'JWT' || !header.kid) return null;
    const set = keySet(env), key = set.keys.find(k => k.kid === header.kid && k.status !== 'revoked');
    if (!key || (key.status === 'retiring' && (!key.publishUntil || key.publishUntil < nowSeconds()))) return null;
    const publicOnly = { kty: 'RSA', n: key.publicJwk.n, e: key.publicJwk.e, ext: true };
    const pub = await crypto.subtle.importKey('jwk', publicOnly, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', pub, unb64u(parts[2]), te.encode(parts[0] + '.' + parts[1]))) return null;
    const now = nowSeconds();
    if (claims.iss !== issuer(env) || claims.aud !== expectedAudience || typeof claims.sub !== 'string' || typeof claims.jti !== 'string' ||
        !Number.isInteger(claims.iat) || !Number.isInteger(claims.exp) || claims.iat > now + 60 || claims.exp <= now ||
        claims.exp - claims.iat > 600) return null;
    return claims;
  } catch { return null; }
}
async function authenticatedSession(req: Request, env: OidcEnv): Promise<Session | null> {
  const token = cookie(req, '__Host-izakhono_session');
  if (!token || token.length > 8192 || !env.FORTRESS_SESSION_HMAC_SECRET || env.FORTRESS_SESSION_HMAC_SECRET.length < 32) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(unb64u(parts[0]))) as { alg?: string; typ?: string };
    const claims = JSON.parse(new TextDecoder().decode(unb64u(parts[1]))) as Record<string, any>;
    if (head.alg !== 'HS256' || head.typ !== 'JWT' || claims.iss !== (env.FORTRESS_SESSION_ISSUER || 'https://fortress.izakhono.internal') ||
        claims.aud !== (env.FORTRESS_SESSION_AUDIENCE || 'izakhono-creator') || typeof claims.sub !== 'string' || typeof claims.jti !== 'string' ||
        !Number.isInteger(claims.exp) || claims.exp <= nowSeconds()) return null;
    const key = await crypto.subtle.importKey('raw', te.encode(env.FORTRESS_SESSION_HMAC_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('HMAC', key, unb64u(parts[2]), te.encode(parts[0] + '.' + parts[1]))) return null;
    const row = await env.DB.prepare(`SELECT p.id,p.tenant_id,p.email,p.display_name,p.role,p.active,s.mfa_verified_at,s.mfa_amr_json
      FROM refresh_sessions s JOIN principals p ON p.id=s.principal_id
      WHERE s.access_jti=? AND s.principal_id=? AND s.revoked_at IS NULL AND s.expires_at>? LIMIT 1`)
      .bind(claims.jti, claims.sub, nowSeconds()).first<any>();
    if (!row || row.active !== 1) return null;
    return { principal: row as Principal, mfa_verified_at: row.mfa_verified_at ?? null, mfa_amr_json: row.mfa_amr_json || '["pwd"]' };
  } catch { return null; }
}
async function oidcRateLimit(env: OidcEnv, bucket: string, limit: number): Promise<boolean> {
  const now = nowSeconds();
  const row = await env.DB.prepare('INSERT INTO login_rate_limits(bucket,window_started,attempts) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN window_started < ? THEN 1 ELSE attempts+1 END,window_started=CASE WHEN window_started < ? THEN excluded.window_started ELSE window_started END RETURNING attempts')
    .bind(bucket, now, now - 900, now - 900).first<{attempts:number}>();
  return Boolean(row && row.attempts <= limit);
}
async function getClient(env: OidcEnv, clientId: string): Promise<Client | null> {
  return env.DB.prepare('SELECT * FROM oauth_clients WHERE client_id=? AND enabled=1 LIMIT 1').bind(clientId).first<Client>();
}
function clientRedirects(c: Client): string[] {
  const values = JSON.parse(c.redirect_uris_json);
  if (!Array.isArray(values) || values.some(x => typeof x !== 'string')) throw new Error('Invalid registered redirect URI list');
  return values;
}
function clientScopes(c: Client): string[] {
  const values = JSON.parse(c.allowed_scopes_json);
  if (!Array.isArray(values) || values.some(x => typeof x !== 'string')) throw new Error('Invalid registered scope list');
  return values;
}
async function hasScopeGrants(env: OidcEnv, clientId: string, principalId: string, scopes: string[]): Promise<boolean> {
  const protectedScopes = scopes.filter(s => !['openid', 'profile', 'email'].includes(s));
  for (const scope of protectedScopes) {
    const grant = await env.DB.prepare('SELECT id FROM oauth_principal_scopes WHERE client_id=? AND principal_id=? AND scope=? AND revoked_at IS NULL LIMIT 1')
      .bind(clientId, principalId, scope).first<{id:string}>();
    if (!grant) return false;
  }
  return true;
}
function basicClient(req: Request): { id: string; secret: string } | null {
  const value = req.headers.get('authorization') || '';
  const m = value.match(/^Basic\s+([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  try {
    const decoded = atob(m[1]), i = decoded.indexOf(':');
    if (i < 1) return null;
    return { id: decoded.slice(0, i), secret: decoded.slice(i + 1) };
  } catch { return null; }
}
async function authenticateClient(req: Request, env: OidcEnv): Promise<Client | null> {
  const credentials = basicClient(req);
  if (!credentials || credentials.secret.length < 32) return null;
  const c = await getClient(env, credentials.id);
  if (!c || !constantTimeEqual(await sha256(credentials.secret), c.client_secret_hash)) return null;
  return c;
}
async function sessionForAuthorize(req: Request, env: OidcEnv, client: Client): Promise<{ session: Session; amr: string[]; acr: string } | null> {
  const session = await authenticatedSession(req, env);
  if (!session) return null;
  let amr: string[];
  try { amr = JSON.parse(session.mfa_amr_json); } catch { return null; }
  if (!Array.isArray(amr) || !amr.includes('pwd')) return null;
  const freshMfa = session.mfa_verified_at !== null && session.mfa_verified_at >= nowSeconds() - 600 && amr.includes('otp');
  if (client.require_mfa === 1 && !freshMfa) return null;
  return { session, amr, acr: freshMfa ? 'urn:fortress:loa:2' : 'urn:fortress:loa:1' };
}
async function discovery(env: OidcEnv): Promise<Response> {
  keySet(env);
  const base = issuer(env);
  return json({
    issuer: base,
    authorization_endpoint: base + '/oauth/authorize',
    token_endpoint: base + '/oauth/token',
    userinfo_endpoint: base + '/oauth/userinfo',
    jwks_uri: base + '/.well-known/jwks.json',
    revocation_endpoint: base + '/oauth/revoke',
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
    grant_types_supported: ['authorization_code'],
    scopes_supported: ['openid', 'profile', 'email', 'connecta.appeals.read', 'connecta.appeals.decide'],
    claims_supported: ['iss', 'sub', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'acr', 'amr', 'name', 'email'],
    code_challenge_methods_supported: ['S256']
  });
}
async function authorize(req: Request, env: OidcEnv): Promise<Response> {
  if (req.method !== 'GET') return formError('method_not_allowed', 405);
  const u = new URL(req.url), clientId = u.searchParams.get('client_id') || '', redirectUri = u.searchParams.get('redirect_uri') || '';
  const responseType = u.searchParams.get('response_type'), scopeText = u.searchParams.get('scope') || '', state = u.searchParams.get('state') || '';
  const nonce = u.searchParams.get('nonce') || '', challenge = u.searchParams.get('code_challenge') || '', method = u.searchParams.get('code_challenge_method');
  if (responseType !== 'code' || !clientId || !redirectUri || !state || state.length > 512 || !nonce || nonce.length > 512 ||
      !/^[A-Za-z0-9_-]{43}$/.test(challenge) || method !== 'S256') return formError('invalid_request');
  const client = await getClient(env, clientId);
  if (!client) return formError('unauthorized_client', 401);
  if (!clientRedirects(client).includes(redirectUri)) return formError('invalid_redirect_uri', 400);
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (!await oidcRateLimit(env, 'oidc-authorize:' + client.client_id + ':' + await sha256(ip), 60)) return formError('slow_down', 429);
  const scopes = [...new Set(scopeText.split(/\s+/).filter(Boolean))], allowed = clientScopes(client);
  if (!scopes.includes('openid') || scopes.some(s => !allowed.includes(s))) return formError('invalid_scope');
  const protectedScopes = scopes.some(s => !['openid','profile','email'].includes(s));
  if (protectedScopes && client.require_mfa !== 1) return formError('unauthorized_client', 403);
  if (client.require_mfa === 1 && !protectedScopes) return formError('invalid_scope', 400);
  const currentSession = await authenticatedSession(req, env);
  if (!currentSession) {
    const login = new URL('/fortress/login', req.url);
    login.searchParams.set('return_to', u.pathname + u.search);
    return new Response(null, { status: 302, headers: { location: login.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  }
  if (!await hasScopeGrants(env, client.client_id, currentSession.principal.id, scopes)) return formError('insufficient_scope', 403);
  const auth = await sessionForAuthorize(req, env, client);
  if (!auth) {
    const login = new URL('/fortress/login', req.url);
    login.searchParams.set('return_to', u.pathname + u.search);
    return new Response(null, { status: 302, headers: { location: login.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
  }
  const code = b64u(crypto.getRandomValues(new Uint8Array(32))), now = nowSeconds();
  await env.DB.prepare(`INSERT INTO oauth_authorization_codes
    (id,code_hash,client_id,principal_id,redirect_uri,nonce,code_challenge,scopes_json,auth_time,acr,amr_json,expires_at,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), await sha256(code), client.client_id, auth.session.principal.id, redirectUri, nonce, challenge,
      JSON.stringify(scopes), auth.session.mfa_verified_at || now, auth.acr, JSON.stringify(auth.amr), now + 60, now).run();
  const dest = new URL(redirectUri); dest.searchParams.set('code', code); dest.searchParams.set('state', state);
  return new Response(null, { status: 302, headers: { location: dest.toString(), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
async function token(req: Request, env: OidcEnv): Promise<Response> {
  if (req.method !== 'POST') return formError('method_not_allowed', 405);
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (!await oidcRateLimit(env, 'oidc-token-ip:' + await sha256(ip), 60)) return formError('slow_down', 429);
  const client = await authenticateClient(req, env);
  if (!client) return formError('invalid_client', 401);
  if (!await oidcRateLimit(env, 'oidc-token:' + client.client_id + ':' + await sha256(ip), 30)) return formError('slow_down', 429);
  if (!(req.headers.get('content-type') || '').toLowerCase().startsWith('application/x-www-form-urlencoded')) return formError('invalid_request');
  const rawBody = await req.text();
  if (rawBody.length > 4096) return formError('invalid_request', 413);
  const body = new URLSearchParams(rawBody);
  if (body.get('grant_type') !== 'authorization_code') return formError('unsupported_grant_type');
  const code = body.get('code') || '', redirectUri = body.get('redirect_uri') || '', verifier = body.get('code_verifier') || '';
  if (!code || code.length > 256 || verifier.length < 43 || verifier.length > 128 || !/^[A-Za-z0-9._~-]+$/.test(verifier)) return formError('invalid_grant');
  const row = await env.DB.prepare('SELECT * FROM oauth_authorization_codes WHERE code_hash=? AND client_id=? AND consumed_at IS NULL AND expires_at>? LIMIT 1')
    .bind(await sha256(code), client.client_id, nowSeconds()).first<any>();
  if (!row || row.redirect_uri !== redirectUri || await sha256(verifier) !== row.code_challenge) return formError('invalid_grant');
  const consumed = await env.DB.prepare('UPDATE oauth_authorization_codes SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND expires_at>?')
    .bind(nowSeconds(), row.id, nowSeconds()).run();
  if ((consumed.meta?.changes || 0) !== 1) return formError('invalid_grant');
  const p = await env.DB.prepare('SELECT id,tenant_id,email,display_name,role,active FROM principals WHERE id=? LIMIT 1')
    .bind(row.principal_id).first<Principal>();
  if (!p || p.active !== 1) return formError('invalid_grant');
  const scopes = JSON.parse(row.scopes_json) as string[], amr = JSON.parse(row.amr_json) as string[];
  if (scopes.some(s => !['openid','profile','email'].includes(s)) && client.require_mfa !== 1) return formError('invalid_grant');
  if (!await hasScopeGrants(env, client.client_id, p.id, scopes)) return formError('invalid_grant');
  if (client.require_mfa === 1 && (row.acr !== 'urn:fortress:loa:2' || !amr.includes('otp') || row.auth_time < nowSeconds() - 600)) return formError('invalid_grant');
  const now = nowSeconds(), accessJti = crypto.randomUUID(), idJti = crypto.randomUUID(), base = issuer(env);
  const idToken = await signJwt(env, { iss: base, sub: p.id, aud: client.client_id, iat: now, exp: now + 300, jti: idJti, auth_time: row.auth_time, nonce: row.nonce, acr: row.acr, amr });
  const accessToken = await signJwt(env, { iss: base, sub: p.id, aud: client.audience, iat: now, exp: now + 300, jti: accessJti, client_id: client.client_id, token_use: 'access', scope: scopes.join(' '), auth_time: row.auth_time, acr: row.acr, amr });
  await env.DB.prepare('INSERT INTO oauth_access_sessions(jti,client_id,principal_id,scopes_json,expires_at,created_at) VALUES(?,?,?,?,?,?)')
    .bind(accessJti, client.client_id, p.id, JSON.stringify(scopes), now + 300, now).run();
  return json({ access_token: accessToken, token_type: 'Bearer', expires_in: 300, id_token: idToken, scope: scopes.join(' ') });
}
async function userinfo(req: Request, env: OidcEnv): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return formError('method_not_allowed', 405);
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (!await oidcRateLimit(env, 'oidc-userinfo-ip:' + await sha256(ip), 600)) return formError('slow_down', 429);
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return formError('invalid_token', 401);
  let untrusted: Record<string, any>;
  try { const parts = token.split('.'); if (parts.length !== 3) return formError('invalid_token', 401); untrusted = JSON.parse(new TextDecoder().decode(unb64u(parts[1]))); } catch { return formError('invalid_token', 401); }
  if (typeof untrusted.client_id !== 'string' || typeof untrusted.jti !== 'string' || untrusted.token_use !== 'access') return formError('invalid_token', 401);
  const client = await getClient(env, untrusted.client_id);
  if (!client) return formError('invalid_token', 401);
  const claims = await verifyJwt(env, token, client.audience);
  if (!claims || claims.client_id !== client.client_id || claims.token_use !== 'access') return formError('invalid_token', 401);
  const live = await env.DB.prepare('SELECT s.scopes_json,p.id,p.email,p.display_name,p.active FROM oauth_access_sessions s JOIN principals p ON p.id=s.principal_id WHERE s.jti=? AND s.client_id=? AND s.principal_id=? AND s.revoked_at IS NULL AND s.expires_at>? LIMIT 1')
    .bind(claims.jti, claims.client_id, claims.sub, nowSeconds()).first<any>();
  if (!live || live.active !== 1) return formError('invalid_token', 401);
  const scopes = JSON.parse(live.scopes_json) as string[];
  if (scopes.some(s => !['openid','profile','email'].includes(s)) && client.require_mfa !== 1) return formError('invalid_token', 401);
  if (!await hasScopeGrants(env, claims.client_id, live.id, scopes)) return formError('invalid_token', 401);
  const result: Record<string, unknown> = { sub: live.id };
  if (scopes.includes('profile')) result.name = live.display_name;
  if (scopes.includes('email')) result.email = live.email;
  return json(result);
}
async function revoke(req: Request, env: OidcEnv): Promise<Response> {
  if (req.method !== 'POST') return formError('method_not_allowed', 405);
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (!await oidcRateLimit(env, 'oidc-revoke-ip:' + await sha256(ip), 60)) return formError('slow_down', 429);
  const client = await authenticateClient(req, env);
  if (!client) return formError('invalid_client', 401);
  if (!await oidcRateLimit(env, 'oidc-revoke:' + client.client_id + ':' + await sha256(ip), 30)) return formError('slow_down', 429);
  if (!(req.headers.get('content-type') || '').toLowerCase().startsWith('application/x-www-form-urlencoded')) return formError('invalid_request');
  const rawBody = await req.text();
  if (rawBody.length > 4096) return formError('invalid_request', 413);
  const body = new URLSearchParams(rawBody), token = body.get('token') || '';
  if (!token) return json({});
  const claims = await verifyJwt(env, token, client.audience);
  if (claims && claims.client_id === client.client_id && claims.token_use === 'access') {
    await env.DB.prepare('UPDATE oauth_access_sessions SET revoked_at=? WHERE jti=? AND client_id=? AND revoked_at IS NULL')
      .bind(nowSeconds(), claims.jti, client.client_id).run();
  }
  return json({});
}
export async function handleOidc(req: Request, env: OidcEnv): Promise<Response> {
  const path = new URL(req.url).pathname;
  try {
    if (path === '/.well-known/openid-configuration' && req.method === 'GET') return await discovery(env);
    if (path === '/.well-known/jwks.json' && req.method === 'GET') {
      const set = keySet(env), now = nowSeconds();
      return json({ keys: set.keys.filter(k => k.status === 'active' || (k.status === 'retiring' && k.publishUntil && k.publishUntil >= now)).map(publicJwk) });
    }
    if (path === '/oauth/authorize') return await authorize(req, env);
    if (path === '/oauth/token') return await token(req, env);
    if (path === '/oauth/userinfo') return await userinfo(req, env);
    if (path === '/oauth/revoke') return await revoke(req, env);
    return formError('not_found', 404);
  } catch {
    return formError('temporarily_unavailable', 503);
  }
}
export const oidcInternals = { b64u, unb64u, sha256, keySet, signJwt, verifyJwt, hasScopeGrants };
