const NAV_SERVICE = Object.freeze({
  id: 'izakhono-nav',
  name: 'IZAKHONO NAV',
  kind: 'navigation',
  logical_node_id: 'NODE01',
  required_node01: false,
  health_path: '/api/health',
  execution_mode: 'independent-service'
});

function normalizeBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('NODE01_NAV_ENGINE_URL must be an HTTP(S) origin or base path without credentials, query, or fragment');
  }
  return url.toString().replace(/\/+$/, '');
}

export function createServiceRegistry({
  engineUrl = process.env.NODE01_NAV_ENGINE_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 3000
} = {}) {
  const navBaseUrl = normalizeBaseUrl(engineUrl);

  function get(id) {
    if (id !== NAV_SERVICE.id) return null;
    return {
      ...NAV_SERVICE,
      configured: Boolean(navBaseUrl),
      status: navBaseUrl ? 'configured' : 'not_configured'
    };
  }

  return {
    list() { return [get(NAV_SERVICE.id)]; },
    get,
    async health(id) {
      const service = get(id);
      if (!service) return null;
      if (!navBaseUrl) {
        return {
          service_id: service.id,
          configured: false,
          healthy: false,
          status: 'not_configured',
          required_node01: false
        };
      }
      if (typeof fetchImpl !== 'function') {
        return {
          service_id: service.id,
          configured: true,
          healthy: false,
          status: 'unavailable',
          reason: 'fetch_unavailable',
          required_node01: false
        };
      }
      try {
        const response = await fetchImpl(new URL(service.health_path, navBaseUrl), {
          method: 'GET',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(timeoutMs)
        });
        const payload = await response.json();
        const healthy = response.ok
          && payload?.product === 'IZAKHONO NAV ENGINE'
          && payload?.ready === true
          && payload?.routing === 'ready'
          && payload?.search === 'ready'
          && payload?.tiles === 'ready'
          && payload?.node01Required === false;
        return {
          service_id: service.id,
          configured: true,
          healthy,
          status: healthy ? 'ready' : 'degraded',
          runtime_id: payload?.runtimeId || null,
          release_id: payload?.releaseId || null,
          dependencies: {
            routing: payload?.routing || 'unknown',
            search: payload?.search || 'unknown',
            tiles: payload?.tiles || 'unknown'
          },
          required_node01: false
        };
      } catch {
        return {
          service_id: service.id,
          configured: true,
          healthy: false,
          status: 'unavailable',
          reason: 'health_probe_failed',
          required_node01: false
        };
      }
    }
  };
}
