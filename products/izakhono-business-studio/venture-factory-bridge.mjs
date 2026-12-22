/**
 * Server-side bridge from IZAKHONO Business Studio to the existing Venture Factory API.
 * Never expose the owner key in a browser bundle or persist customer bearer tokens.
 */

function normalizedBaseUrl(value) {
  const raw = String(value || '').trim().replace(/\/$/, '');
  if (!raw) throw new Error('venture_factory_url_required');
  const url = new URL(raw);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new Error('venture_factory_https_required');
  }
  if (url.username || url.password || url.search || url.hash) throw new Error('invalid_venture_factory_url');
  return raw;
}

function requireToken(value, name) {
  const token = String(value || '').trim();
  if (!token || token.length > 4096 || /\s/.test(token)) throw new Error(name + '_required');
  return token;
}

async function requestJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, { redirect: 'error', cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(String(data.error || 'venture_factory_http_' + response.status));
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function toVentureIdea(blueprint) {
  if (!blueprint || typeof blueprint !== 'object' || !blueprint.business) throw new Error('valid_business_blueprint_required');
  const name = String(blueprint.business.name || '').trim();
  const description = String(blueprint.business.description || '').trim();
  if (!name || !description) throw new Error('blueprint_business_name_and_description_required');
  return [
    'Business: ' + name,
    'Description: ' + description,
    'Requested workflow: ' + (Array.isArray(blueprint.workflow) ? blueprint.workflow.join(', ') : 'not supplied'),
    'Expected outputs: ' + (Array.isArray(blueprint.outputs) ? blueprint.outputs.join('; ') : 'not supplied'),
  ].join('\n');
}

/**
 * Creates a Venture Factory plan under the signed-in customer's bearer session.
 * The bearer token is sent only in the Authorization header and is never returned or stored.
 */
export async function createBusinessStudioVenturePlan({
  baseUrl, sessionToken, blueprint, country = 'South Africa',
  monthlyPriceZar = 499, targetMonthlyRevenueZar = 100000,
  fetchImpl = fetch,
}) {
  const base = normalizedBaseUrl(baseUrl);
  const token = requireToken(sessionToken, 'customer_session_token');
  const idea = toVentureIdea(blueprint);
  const result = await requestJson(fetchImpl, base + '/api/plan', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: 'Bearer ' + token,
    },
    body: JSON.stringify({
      idea,
      country: String(country || 'South Africa').slice(0, 100),
      monthly_price_zar: Number(monthlyPriceZar),
      target_monthly_revenue_zar: Number(targetMonthlyRevenueZar),
    }),
  });
  if (!result.id || !result.plan) throw new Error('venture_factory_plan_receipt_missing');
  return {
    planId: result.id,
    ventureName: result.plan.venture?.name || blueprint.business.name,
    planVersion: result.plan.plan_version || null,
    accessMode: result.access_mode || 'subscriber',
    promotion: 'owner_approval_required',
    publicLive: false,
  };
}

/**
 * Owner-only promotion of an existing plan. This is intentionally a separate call
 * and must run only in a trusted server context after explicit owner approval.
 */
export async function promoteBusinessStudioPlan({
  baseUrl, planId, ownerKey, fetchImpl = fetch,
}) {
  const base = normalizedBaseUrl(baseUrl);
  const key = requireToken(ownerKey, 'venture_factory_owner_key');
  const id = String(planId || '').trim();
  if (!/^vf_[a-f0-9]{32}$/i.test(id)) throw new Error('invalid_venture_factory_plan_id');
  const result = await requestJson(fetchImpl, base + '/api/plans/' + encodeURIComponent(id) + '/build', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'x-venture-factory-key': key,
    },
  });
  if (!result.build && !result.already_built) throw new Error('builder_promotion_receipt_missing');
  return {
    buildId: result.build?.id || null,
    project: result.build?.project || null,
    alreadyBuilt: result.already_built === true,
    publicLive: result.public_live === true,
    nextGate: result.build?.next_gate || 'deployment-verification',
  };
}
