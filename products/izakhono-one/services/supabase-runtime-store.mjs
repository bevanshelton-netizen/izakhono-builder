function cleanBase(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function parseBody(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function normalizeRows(input) {
  return input.filter(row => row && typeof row.service_slug === 'string').map(row => ({
    service_slug: row.service_slug,
    state: row.state,
    health: row.health,
    version: row.version,
    last_check_at: row.last_check_at || null,
    last_event_at: null,
    metadata: {}
  }));
}

export function createSupabaseRuntimeStore({
  url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_SERVICE_ROLE_KEY,
  rpc = 'iz_one_service_runtime_read',
  publicRpcUrl = '',
  edgeUrl = '',
  anonKey = '',
  fetchImpl = globalThis.fetch
} = {}) {
  const base = cleanBase(url);
  const secret = String(key || '').trim();
  const publicRpc = String(publicRpcUrl || '').trim();
  const publicEdge = String(edgeUrl || '').trim();
  const publicKey = String(anonKey || '').trim();
  const serviceRoleAvailable = Boolean(base && secret && typeof fetchImpl === 'function');
  const publicRpcAvailable = Boolean(publicRpc && publicKey && typeof fetchImpl === 'function');
  const edgeAvailable = Boolean(publicEdge && publicKey && typeof fetchImpl === 'function');
  const available = serviceRoleAvailable || publicRpcAvailable || edgeAvailable;
  const target = `${base}/rest/v1/rpc/${rpc}`;

  return {
    contract: {
      available,
      persistence: 'supabase',
      schema: 'public',
      table: 'one.service_runtime_state',
      rpc,
      transport: serviceRoleAvailable ? 'restricted-service-role-rpc' : publicRpcAvailable ? 'public-sanitized-rpc' : edgeAvailable ? 'public-sanitized-edge-status' : 'not-configured',
      access: serviceRoleAvailable ? 'read-only' : publicRpcAvailable || edgeAvailable ? 'public-sanitized-read-only' : 'read-only',
      secretConfigured: Boolean(secret),
      publicStatusConfigured: publicRpcAvailable || edgeAvailable
    },
    async list() {
      if (serviceRoleAvailable) {
        const headers = { accept: 'application/json', 'content-type': 'application/json', apikey: secret, authorization: `Bearer ${secret}`, 'content-profile': 'public', 'accept-profile': 'public' };
        try {
          const response = await fetchImpl(target, { method: 'POST', headers, body: '{}', signal: AbortSignal.timeout(5000) });
          const body = parseBody(await response.text());
          if (!response.ok || !Array.isArray(body)) return { ok: false, reason: 'supabase_runtime_read_failed', status: response.status, rows: [] };
          return { ok: true, rows: normalizeRows(body), source: 'supabase-service-role-rpc', sideEffects: false };
        } catch { return { ok: false, reason: 'supabase_runtime_unreachable', rows: [] }; }
      }
      let lastFailure = null;
      if (publicRpcAvailable) {
        try {
          const response = await fetchImpl(publicRpc, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json', apikey: publicKey, authorization: `Bearer ${publicKey}` }, body: '{}', signal: AbortSignal.timeout(5000) });
          const body = parseBody(await response.text());
          if (response.ok && body?.ok && Array.isArray(body.runtime)) return { ok: true, rows: normalizeRows(body.runtime), source: 'supabase-public-rpc', sideEffects: false };
          lastFailure = { ok: false, reason: body?.error || 'supabase_runtime_public_rpc_failed', status: response.status, errorCode: body?.error || null, rows: [] };
        } catch { lastFailure = { ok: false, reason: 'supabase_runtime_public_rpc_unreachable', rows: [] }; }
      }
      if (edgeAvailable) {
        try {
          const response = await fetchImpl(publicEdge, { method: 'GET', headers: { accept: 'application/json', apikey: publicKey, authorization: `Bearer ${publicKey}` }, signal: AbortSignal.timeout(5000) });
          const body = parseBody(await response.text());
          if (response.ok && body?.ok && Array.isArray(body.runtime)) return { ok: true, rows: normalizeRows(body.runtime), source: 'supabase-edge-status', sideEffects: false };
          return { ok: false, reason: body?.error || 'supabase_runtime_edge_read_failed', status: response.status, errorCode: body?.database_reason || body?.error || null, databaseStatus: body?.database_status || null, rows: [] };
        } catch { return { ok: false, reason: 'supabase_runtime_edge_unreachable', rows: [] }; }
      }
      return lastFailure || { ok: false, reason: 'supabase_runtime_store_not_configured', rows: [] };
    }
  };
}
