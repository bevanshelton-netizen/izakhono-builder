function cleanBase(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function parseBody(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export function createSupabaseRuntimeStore({
  url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_SERVICE_ROLE_KEY,
  rpc = 'iz_one_service_runtime_read',
  fetchImpl = globalThis.fetch
} = {}) {
  const base = cleanBase(url);
  const secret = String(key || '').trim();
  const available = Boolean(base && secret && typeof fetchImpl === 'function');
  const target = `${base}/rest/v1/rpc/${rpc}`;

  return {
    contract: {
      available,
      persistence: 'supabase',
      schema: 'public',
      table: 'one.service_runtime_state',
      rpc,
      transport: 'restricted-service-role-rpc',
      access: 'read-only',
      secretConfigured: Boolean(secret)
    },
    async list() {
      if (!available) return { ok: false, reason: 'supabase_runtime_store_not_configured', rows: [] };
      const headers = {
        accept: 'application/json',
        'content-type': 'application/json',
        apikey: secret,
        authorization: `Bearer ${secret}`,
        'content-profile': 'public',
        'accept-profile': 'public'
      };
      try {
        const response = await fetchImpl(target, {
          method: 'POST',
          headers,
          body: '{}',
          signal: AbortSignal.timeout(5000)
        });
        const text = await response.text();
        const body = parseBody(text);
        if (!response.ok || !Array.isArray(body)) {
          return { ok: false, reason: 'supabase_runtime_read_failed', status: response.status, rows: [] };
        }
        const rows = body.filter(row => row && typeof row.service_slug === 'string').map(row => ({
          service_slug: row.service_slug,
          state: row.state,
          health: row.health,
          version: row.version,
          last_check_at: row.last_check_at || null,
          last_event_at: null,
          metadata: {}
        }));
        return { ok: true, rows, source: 'supabase', sideEffects: false };
      } catch {
        return { ok: false, reason: 'supabase_runtime_unreachable', rows: [] };
      }
    }
  };
}
