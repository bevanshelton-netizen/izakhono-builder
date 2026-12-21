'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decide } = require('./policy-engine');
const event = (type, data = {}) => ({ id: 'evt-001', occurredAt: '2026-12-09T10:00:00Z', type, data });

test('dispatch proceeds automatically only when all required gates pass', () => {
  const r = decide(event('trip_requested', { driverEligible:true, vehicleEligible:true, navProviderApproved:true, identityServiceReady:true, dispatchServiceReady:true }));
  assert.equal(r.mode, 'AUTONOMOUS');
  assert.ok(r.actions.includes('issue_expiring_trip_offer'));
});
test('unapproved NAV provider blocks dispatch', () => {
  const r = decide(event('trip_requested', { driverEligible:true, vehicleEligible:true, navProviderApproved:false, identityServiceReady:true, dispatchServiceReady:true }));
  assert.equal(r.mode, 'SAFE_HOLD');
  assert.ok(r.holds.includes('nav_provider_not_approved'));
});
test('emergency requires human responder acknowledgement', () => {
  const r = decide(event('hijacking_report'));
  assert.equal(r.mode, 'EMERGENCY');
  assert.ok(r.escalations[0].requiresHuman);
  assert.ok(r.actions.includes('retry_until_acknowledged'));
});
test('routine support is automated', () => {
  assert.equal(decide(event('routine_support_request')).mode, 'AUTONOMOUS');
});
test('unknown event is never guessed', () => {
  assert.equal(decide(event('mystery_event')).mode, 'HUMAN_REVIEW');
});
test('trip cannot financially settle without verification', () => {
  const r = decide(event('trip_completed', { tripStateValid:true, passengerVerificationSatisfied:false }));
  assert.equal(r.mode, 'SAFE_HOLD');
  assert.ok(r.actions.includes('hold_financial_posting'));
});
test('invalid event fails closed', () => {
  assert.equal(decide({type:'trip_requested'}).mode, 'SAFE_HOLD');
});
