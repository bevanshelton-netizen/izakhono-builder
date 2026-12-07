function bearer(headers = {}) {
  const value = headers.authorization || headers.Authorization || '';
  const match = String(value).match(/^Bearer\\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function ownerIds(value) {
  return new Set(String(value || '').split(',').map(item => item.trim()).filter(Boolean));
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
      uses_user_metadata: false
    },
    async authenticate(headers = {}) {
      if (configurationError) return null;
      const token = bearer(headers);
      if (!token || token.length > 8192) return null;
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
        return {
          id,
          role: 'owner',
          authenticated: true,
          verified: true,
          identity_provider: 'supabase-auth'
        };
      } catch {
        return null;
      }
    }
  };
}
