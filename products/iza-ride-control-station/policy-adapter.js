'use strict';

const crypto = require('node:crypto');
const { decide } = require('./policy-engine');

const ALLOWED_RUNTIME_ACTIONS = new Set([
  'notify_requester_of_unavailability','queue_for_safe_retry','close_expired_offer',
  'record_dispatch_decision','announce_navigation_unavailable','record_route_change',
  'hold_financial_posting','request_trip_state_reconciliation','preserve_event',
  'preserve_relevant_evidence','restrict_sensitive_data_access','pause_affected_workflow',
  'disable_affected_capability','retry_with_backoff','notify_duty_channel','classify_request',
  'send_policy_approved_response','create_case_if_unresolved','refresh_provider_eligibility_cache',
  'record_provider_status','block_provider_from_new_assignments','notify_provider_and_operations'
]);

function prepareDecision(event) {
  const decision = decide({
    id: event.event_id,
    occurredAt: event.occurred_at,
    type: event.event_type,
    data: event.data || {}
  });
  const actions = decision.actions.filter(action => ALLOWED_RUNTIME_ACTIONS.has(action));
  const withheld_actions = decision.actions.filter(action => !ALLOWED_RUNTIME_ACTIONS.has(action));
  return {
    decision,
    payload: {
      entity_id: event.entity_id,
      mode: decision.mode,
      policy_version: process.env.IZA_RIDE_POLICY_VERSION || '1.0.0',
      actions,
      withheld_actions
    }
  };
}

function signedHeaders(role, secret, method, path, rawBody) {
  if (!secret || secret.length < 32) throw new Error(role + ' HMAC secret is missing or too short');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const digest = crypto.createHash('sha256').update(rawBody).digest('hex');
  const message = [timestamp, nonce, method.toUpperCase(), path, digest].join('.');
  const signature = crypto.createHmac('sha256', secret).update(message).digest('hex');
  return {
    'content-type': 'application/json',
    'x-izakhono-client': role,
    'x-izakhono-timestamp': timestamp,
    'x-izakhono-nonce': nonce,
    'x-izakhono-signature': signature
  };
}

async function post(baseUrl, path, role, secret, payload) {
  const rawBody = JSON.stringify(payload);
  const response = await fetch(new URL(path, baseUrl), {
    method: 'POST',
    headers: signedHeaders(role, secret, 'POST', path, rawBody),
    body: rawBody,
    signal: AbortSignal.timeout(8000)
  });
  const result = await response.json();
  if (!response.ok) throw new Error('Control Station ' + response.status + ': ' + JSON.stringify(result));
  return result;
}

async function processEvent(event, env = process.env) {
  const baseUrl = env.IZA_RIDE_CONTROL_URL || 'http://127.0.0.1:9987';
  if (!event || typeof event !== 'object') throw new Error('Event object is required');
  for (const key of ['event_id','entity_id','event_type','occurred_at']) {
    if (typeof event[key] !== 'string' || !event[key]) throw new Error('Missing event field: ' + key);
  }
  const ingressSecret = env.IZA_RIDE_INGRESS_HMAC_SECRET || '';
  const policySecret = env.IZA_RIDE_POLICY_HMAC_SECRET || '';
  const stored = await post(baseUrl, '/v1/events', 'ingress', ingressSecret, {
    entity_id: event.entity_id,
    event_id: event.event_id,
    event_type: event.event_type,
    occurred_at: event.occurred_at,
    payload: { platform_id: event.platform_id || 'iza-ride', correlation_id: event.correlation_id || event.event_id, source: event.source || 'operations', data: event.data || {} }
  });
  if (stored.duplicate) return { accepted: true, duplicate: true, state: stored.state };
  const prepared = prepareDecision(event);
  const recorded = await post(baseUrl, '/v1/events/' + encodeURIComponent(event.event_id) + '/decision',
    'policy', policySecret, prepared.payload);
  return {
    accepted: true,
    duplicate: false,
    state: recorded.state,
    policy_mode: prepared.decision.mode,
    queued_actions: recorded.queued_actions,
    withheld_actions: prepared.payload.withheld_actions,
    reason: prepared.decision.reason
  };
}

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', async () => {
    try {
      const result = await processEvent(JSON.parse(input));
      process.stdout.write(JSON.stringify(result) + '\n');
    } catch (error) {
      process.stderr.write(String(error.message || error) + '\n');
      process.exitCode = 1;
    }
  });
}

module.exports = { ALLOWED_RUNTIME_ACTIONS, prepareDecision, processEvent, signedHeaders };
