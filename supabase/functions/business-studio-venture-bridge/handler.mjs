import { createBusinessStudioVenturePlan } from '../../../products/izakhono-business-studio/venture-factory-bridge.mjs';

function json(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}

function allowedOrigins(value) {
  return new Set(String(value || '').split(',').map(x => x.trim()).filter(Boolean));
}

function originHeaders(origin) {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-max-age': '600',
    'vary': 'Origin',
  };
}

export function createBusinessStudioBridgeHandler({ env = name => Deno.env.get(name), fetchImpl = fetch } = {}) {
  return async function handle(req) {
    const origins = allowedOrigins(env('BUSINESS_STUDIO_ALLOWED_ORIGINS'));
    const origin = req.headers.get('origin') || '';
    if (!origins.size || !origin || !origins.has(origin)) {
      return json({ ok: false, error: 'origin_not_allowed_or_bridge_not_configured' }, 403);
    }
    const cors = originHeaders(origin);
    if (req.method === 'OPTIONS') return new Response('ok', { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405, cors);
    if (env('BUSINESS_STUDIO_BRIDGE_ENABLED') !== 'true') {
      return json({ ok: false, error: 'business_studio_bridge_disabled' }, 503, cors);
    }

    const authorization = req.headers.get('authorization') || '';
    const match = authorization.match(/^Bearer\\s+(\\S+)$/i);
    if (!match) return json({ ok: false, error: 'customer_session_required' }, 401, cors);

    const baseUrl = env('VENTURE_FACTORY_ORIGIN');
    if (!baseUrl) return json({ ok: false, error: 'venture_factory_origin_not_configured' }, 503, cors);

    let raw;
    try {
      raw = await req.text();
      if (raw.length > 65536) return json({ ok: false, error: 'request_too_large' }, 413, cors);
    } catch {
      return json({ ok: false, error: 'invalid_request' }, 400, cors);
    }

    let body;
    try { body = JSON.parse(raw); }
    catch { return json({ ok: false, error: 'invalid_json' }, 400, cors); }

    try {
      const receipt = await createBusinessStudioVenturePlan({
        baseUrl,
        sessionToken: match[1],
        blueprint: body.blueprint,
        country: body.country || 'South Africa',
        monthlyPriceZar: body.monthlyPriceZar ?? 499,
        targetMonthlyRevenueZar: body.targetMonthlyRevenueZar ?? 100000,
        fetchImpl,
      });
      return json({ ok: true, receipt }, 200, cors);
    } catch (error) {
      const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : 502;
      const safeErrors = new Set([
        'venture_factory_url_required', 'venture_factory_https_required',
        'invalid_venture_factory_url', 'customer_session_token_required',
        'valid_business_blueprint_required', 'blueprint_business_name_and_description_required',
        'venture_factory_plan_receipt_missing',
      ]);
      const code = safeErrors.has(error?.message) ? error.message : 'venture_factory_request_failed';
      return json({ ok: false, error: code }, status, cors);
    }
  };
}
