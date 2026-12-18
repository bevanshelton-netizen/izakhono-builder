'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareDecision, signedHeaders } = require('./policy-adapter');

test('routine support produces only explicitly allowlisted work', () => {
  const prepared = prepareDecision({
    event_id: 'evt-routine-0001',
    entity_id: 'iza-ride',
    event_type: 'routine_support_request',
    occurred_at: '2026-12-09T12:00:00Z'
  });
  assert.equal(prepared.decision.mode, 'AUTONOMOUS');
  assert.deepEqual(prepared.payload.actions, [
    'classify_request','send_policy_approved_response','create_case_if_unresolved'
  ]);
  assert.deepEqual(prepared.payload.withheld_actions, []);
});

test('trip dispatch side effects are withheld until adapters are approved', () => {
  const prepared = prepareDecision({
    event_id: 'evt-trip-request-0001',
    entity_id: 'iza-ride',
    event_type: 'trip_requested',
    occurred_at: '2026-12-09T12:00:00Z',
    data: {driverEligible:true,vehicleEligible:true,navProviderApproved:true,identityServiceReady:true,dispatchServiceReady:true}
  });
  assert.equal(prepared.decision.mode, 'AUTONOMOUS');
  assert.deepEqual(prepared.payload.actions, ['record_dispatch_decision']);
  assert.deepEqual(prepared.payload.withheld_actions, ['calculate_fare','match_eligible_driver','issue_expiring_trip_offer']);
});

test('emergency stays held and every external response action is withheld', () => {
  const prepared = prepareDecision({
    event_id: 'evt-hijack-0001',
    entity_id: 'iza-ride',
    event_type: 'hijacking_report',
    occurred_at: '2026-12-09T12:00:00Z'
  });
  assert.equal(prepared.decision.mode, 'EMERGENCY');
  assert.deepEqual(prepared.payload.actions, []);
  assert.deepEqual(prepared.payload.withheld_actions, [
    'create_emergency_incident','preserve_trip_evidence','notify_configured_emergency_channel','retry_until_acknowledged'
  ]);
});

test('role-specific signatures are emitted with nonce and timestamp', () => {
  const headers = signedHeaders('policy', 'x'.repeat(40), 'POST', '/v1/events/x/decision', '{}');
  assert.equal(headers['x-izakhono-client'], 'policy');
  assert.ok(headers['x-izakhono-nonce']);
  assert.ok(headers['x-izakhono-signature']);
});
