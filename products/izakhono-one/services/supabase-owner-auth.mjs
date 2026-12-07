function bearer(headers = {}) {
  const value = headers.authorization || headers.Authorization || '';
  const match = String(value).match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function ownerIds(value) {
  return new Set(String(value || '').split(',').map(item => item.trim()).filter(Boolean));
}

// This is an untrusted-claims precheck only. The Supabase Auth /user endpoint
// remains responsible for cryptographic token validation and user authentication.
function readVerifiedTokenClaims(token, { issuer, maxTokenAgeSeconds, nowSeconds }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3 || parts.some(part => !part)) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!header || typeof header.alg !== 'string' || !header.alg || header.alg.toLowerCase() === 'none') return null;
    if (claims.iss !== issuer) return null;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes('authenticated') || claims.role !== 'authenticated') return null;
    if (typeof claims.sub !== 'string' || !claims.sub.trim()) return null;
    if (typeof claims.session_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.session_id)) return null;
    if (!Number.isInteger(claims.exp) || !Number.isInteger(claims.iat)) return null;
    if (claims.exp <= nowSeconds || claims.iat > nowSeconds + 30) return null;
    if (claims.exp <= claims.iat || claims.exp - claims.iat > maxTokenAgeSeconds) return null;
    if (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > nowSeconds + 30)) return null;
    return claims;
  } catch {
    return null;
  }
}

export function createSupabaseOwnerAuthenticator({
  url = process.env.SUPABASE_URL,
  serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
  allowedOwnerIds = process.env.IZAKHONO_OWNER_USER_IDS,
  maxTokenAgeSeconds = Number(process.env.IZAKHONO_OWNER_MAX_TOKEN_AGE_SECONDS || 3600),
  schema = process.env.SUPABASE_SCHEMA || 'one',
  sessionIdleTimeoutSeconds = process.env.IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS === undefined ? null : Number(process.env.IZAKHONO_OWNER_SESSION_IDLE_TIMEOUT_SECONDS),
  clock = () => Date.now(),
  fetchImpl = globalThis.fetch
} = {}) {
  const base = String(url || '').trim().replace(/\/+$/, '');
  const secret = String(serviceRoleKey || '').trim();
  const owners = ownerIds(allowedOwnerIds);
  let configurationError = null;
  try {
    if (!base || !secret || owners.size === 0 || typeof fetchImpl !== 'function'
      || !Number.isInteger(maxTokenAgeSeconds) || maxTokenAgeSeconds < 60 || maxTokenAgeSeconds > 86400
      || sessionIdleTimeoutSeconds === null || !Number.isInteger(sessionIdleTimeoutSeconds) || sessionIdleTimeoutSeconds < 0 || sessionIdleTimeoutSeconds > 31536000
      || typeof clock !== 'function') {
      throw new Error('supabase_owner_auth_configuration_incomplete');
    }
    const parsed = new URL(base);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      throw new Error('supabase_owner_auth_https_required');
    }
  } catch (error) {
    configurationError = error.message || 'supabase_owner_auth_configuration_invalid';
  }

  return {
    contract: {
      configured: !configurationError,
      identity_source: 'supabase-auth-user-endpoint',
      owner_authorization: 'explicit-user-id-allowlist',
      token_issuer: base ? base + '/auth/v1' : null,
      token_audience: 'authenticated',
      max_token_age_seconds: maxTokenAgeSeconds,
      session_idle_timeout_seconds: sessionIdleTimeoutSeconds,
      uses_user_metadata: false,
      cryptographic_validation: 'supabase-auth-user-endpoint',
      session_revocation: 'session_id-checked-against-auth.sessions-by-privileged-boolean-rpc'
    },
    async authenticate(headers = {}) {
      if (configurationError) return null;
      const token = bearer(headers);
      if (!token || token.length > 8192) return null;
      const claims = readVerifiedTokenClaims(token, {
        issuer: base + '/auth/v1',
        maxTokenAgeSeconds,
        nowSeconds: Math.floor(clock() / 1000)
      });
      if (!claims || !owners.has(claims.sub)) return null;
      try {
        const response = await fetchImpl(base + '/auth/v1/user', {
          method: 'GET',
          redirect: 'error',
          headers: {
            apikey: secret,
            authorization: 'Bearer ' + token,
            accept: 'application/json'
          },
          signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) return null;
        const raw = await response.text();
        if (raw.length > 16_384) return null;
        const user = JSON.parse(raw);
        const id = String(user?.id || '').trim();
        if (!id || id !== claims.sub || !owners.has(id) || user?.is_anonymous === true) return null;

        // The Auth endpoint validates the JWT; this narrow RPC then checks that
        // its session row still exists. Runtime service_role never reads auth.sessions.
        const sessionResponse = await fetchImpl(base + '/rest/v1/rpc/is_auth_session_active', {
          method: 'POST',
          redirect: 'error',
          headers: {
            apikey: secret,
            authorization: 'Bearer ' + secret,
            accept: 'application/json',
            'content-type': 'application/json',
            'accept-profile': schema,
            'content-profile': schema
          },
          body: JSON.stringify({ p_session_id: claims.session_id, p_user_id: id, p_idle_timeout_seconds: sessionIdleTimeoutSeconds }),
          signal: AbortSignal.timeout(5000)
        });
        if (!sessionResponse.ok) return null;
        const sessionRaw = await sessionResponse.text();
        if (sessionRaw.length > 32 || JSON.parse(sessionRaw) !== true) return null;

        return {
          id,
          role: 'owner',
          authenticated: true,
          verified: true,
          identity_provider: 'supabase-auth',
          session_verified: true
        };
      } catch {
        return null;
      }
    }
  };
}
