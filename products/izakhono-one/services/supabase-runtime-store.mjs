function cleanBase(value) {
  return String(value || '').trim().replace(/\\/+$/, '');
}

function parseBody(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export function createSupabaseRuntimeStore({
  url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_SERVICE_ROLE_KEY,
  schema = 'one',
  fetchImpl = globalThis.fetch
} = {}) {
  const base = cleanBase(url);
  const secret = String(key || '').trim();
  const available = Boolean(base && secret && typeof fetchImpl === 'function');
  const target = `${base}/rest/v1/service_runtime_state`;

  return {
    contract: {
      available,
      persistence: 'supabase',
      schema,
      table: 'service_runtime_state',
      access: 'read-only',
      secretConfigured: Boolean(secret)
    },
    async list() {
      if (!available) return { ok: false, reason: 'supabase_runtime_store_not_configured', rows: [] };
      const headers = {
        accept: 'application/json',
        apikey: secret,
        authorization: `Bearer ${secret}`,
        'accept-profile': schema
      };
      try {
        const response = await fetchImpl(
          `${target}?select=service_slug,state,health,version,last_check_at,last_event_at,metadata&order=service_slug.asc`,
          { method: 'GET', headers, signal: AbortSignal.timeout(5000) }
        );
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
          last_event_at: row.last_event_at || null,
          metadata: row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) ? row.metadata : {}
        }));
        return { ok: true, rows, source: 'supabase', sideEffects: false };
      } catch {
        return { ok: false, reason: 'supabase_runtime_unreachable', rows: [] };
      }
    }
  };
}
