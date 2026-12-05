const SESSION_COOKIE = 'izakhono_owner_session';
const OVERVIEW_PATH = '/api/control-centre/v1/overview';
const MAX_RESPONSE_BYTES = 256 * 1024;

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type':'application/json; charset=utf-8',
      'cache-control':'no-store, private',
      'pragma':'no-cache',
      'x-content-type-options':'nosniff',
      'vary':'Cookie'
    }
  });
}

function readCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0,index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index+1).trim()); } catch { return ''; }
  }
  return '';
}

/**
 * Same-origin owner BFF for the read-only Control Centre overview.
 * Authentication is deliberately injected: this module does not invent an
 * owner identity provider. Until a trusted resolver is wired, it fails closed.
 */
export function createOwnerOverviewBff({
  resolveOwnerSession,
  hostBaseUrl,
  hostRuntimeToken,
  fetchImpl = fetch
} = {}) {
  return async function handle(request) {
    if (request.method !== 'GET') return json(405,{ok:false,error:'method_not_allowed'});
    const url = new URL(request.url);
    if (url.pathname !== OVERVIEW_PATH || url.search || url.hash) return json(404,{ok:false,error:'not_found'});
    const origin = request.headers.get('origin');
    if (!origin || origin !== url.origin) return json(403,{ok:false,error:'same_origin_required'});
    if (request.headers.has('authorization')) return json(400,{ok:false,error:'browser_authorization_header_not_accepted'});
    if (typeof resolveOwnerSession !== 'function' || typeof hostBaseUrl !== 'string' ||
        !hostRuntimeToken || typeof fetchImpl !== 'function') {
      return json(503,{ok:false,error:'owner_bff_not_configured'});
    }
    const sessionToken = readCookie(request.headers.get('cookie'),SESSION_COOKIE);
    if (!/^[a-f0-9]{64}$/i.test(sessionToken)) return json(401,{ok:false,error:'owner_authentication_required'});
    let identity;
    try { identity = await resolveOwnerSession(sessionToken); }
    catch { return json(503,{ok:false,error:'owner_session_service_unavailable'}); }
    if (!identity || identity.status !== 'active' || identity.role !== 'owner') {
      return json(403,{ok:false,error:'owner_access_required'});
    }

    let upstream;
    try { upstream = new URL(OVERVIEW_PATH,hostBaseUrl); }
    catch { return json(503,{ok:false,error:'host_runtime_not_configured'}); }
    if (upstream.protocol !== 'https:' && upstream.hostname !== '127.0.0.1' && upstream.hostname !== 'localhost') {
      return json(503,{ok:false,error:'host_runtime_requires_tls'});
    }
    try {
      const response = await fetchImpl(upstream, {
        method:'GET',
        redirect:'error',
        signal:AbortSignal.timeout(8000),
        headers:{
          authorization:'Bearer '+hostRuntimeToken,
          accept:'application/json',
          'cache-control':'no-store'
        }
      });
      const text = await response.text();
      if (text.length > MAX_RESPONSE_BYTES) return json(502,{ok:false,error:'host_response_too_large'});
      let payload;
      try { payload = JSON.parse(text); } catch { return json(502,{ok:false,error:'host_response_invalid'}); }
      if (!response.ok) return json(response.status === 401 ? 503 : 502,{ok:false,error:'host_runtime_unavailable'});
      if (payload?.schemaVersion !== '1.0' || !['VERIFIED','PARTIAL'].includes(payload.evidenceState)) {
        return json(502,{ok:false,error:'host_response_schema_invalid'});
      }
      return json(200,payload);
    } catch {
      return json(502,{ok:false,error:'host_runtime_unreachable'});
    }
  };
}

export const ownerOverviewBffContract = Object.freeze({
  route:OVERVIEW_PATH,
  method:'GET',
  sessionCookie:SESSION_COOKIE,
  requiredRole:'owner',
  hostTokenExposure:'server-only',
  csrf:'strict-origin-match',
  cache:'no-store'
});
