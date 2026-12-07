function bearer(headers = {}) {
  const value = headers.authorization || headers.Authorization || '';
  const match = String(value).match(/^Bearer\\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function ownerIds(value) {
  return new Set(String(value || '').split(',').map(item => item.trim()).filter(Boolean));
}

function jwtSessionId(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const id = String(payload?.session_id || '').trim().toLowerCase();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function createSupabaseOwnerAuthenticator({
  url = process.env.SUPABASE_URL,
  serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY,
  allowedOwnerIds = process.env.IZAKHONO_OWNER_USER_IDS,
  fetchImpl = globalThis.fetch
} = {}) {
  const base = String(url || '').trim().replace(/\\/+$/, '');
  const secret = String(serviceRoleKey || '').trim();
  const owners = ownerIds(allowedOwnerIds);
  let configurationError = null;
  try {
    if (!base || !secret || owners.size === 0 || typeof fetchImpl !== 'function') {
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
      session_validation: 'required-live-auth-session',
      session_validation_rpc: 'one.validate_owner_session',
      uses_user_metadata: false
    },
    async authenticate(headers = {}) {
      if (configurationError) return null;
      const token = bearer(headers);
      if (!token || token.length > 8192) return null;
      const sessionId = jwtSessionId(token);
      if (!sessionId) return null;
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
        if (!id || !owners.has(id) || user?.is_anonymous === true) return null;

        const sessionResponse = await fetchImpl(base + '/rest/v1/rpc/validate_owner_session', {
          method: 'POST',
          redirect: 'error',
          headers: {
            apikey: secret,
            authorization: 'Bearer ' + secret,
            accept: 'application/json',
            'content-type': 'application/json',
            'accept-profile': 'one',
            'content-profile': 'one'
          },
          body: JSON.stringify({ p_session_id: sessionId, p_user_id: id }),
          signal: AbortSignal.timeout(5000)
        });
        if (!sessionResponse.ok) return null;
        const sessionRaw = await sessionResponse.text();
        if (sessionRaw.length > 1024 || JSON.parse(sessionRaw) !== true) return null;

        return {
          id,
          session_id: sessionId,
          role: 'owner',
          authenticated: true,
          verified: true,
          session_verified: true,
          identity_provider: 'supabase-auth'
        };
      } catch {
        return null;
      }
    }
  };
}
