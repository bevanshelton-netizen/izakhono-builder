'use strict';

// Deterministic policy core. No network, payment, dispatch, or emergency side effects.
// A workflow worker must execute returned actions idempotently and persist every event.
const HUMAN_REVIEW = new Set([
  'identity_mismatch', 'suspected_coercion', 'assault_report', 'hijacking_report',
  'injury_report', 'missing_person', 'child_safeguarding', 'account_takeover',
  'serious_complaint', 'legal_exception', 'high_value_refund', 'permanent_deactivation'
]);
const EMERGENCY = new Set(['assault_report', 'hijacking_report', 'injury_report', 'immediate_threat']);

function decide(event = {}) {
  const actions = [];
  const escalations = [];
  const holds = [];
  const type = String(event.type || '');
  const data = event.data || {};

  if (!event.id || !event.occurredAt || !type) {
    return { mode: 'SAFE_HOLD', actions: [], holds: ['invalid_event'], escalations: [], reason: 'Event requires id, occurredAt and type.' };
  }

  if (EMERGENCY.has(type)) {
    actions.push('create_emergency_incident', 'preserve_trip_evidence', 'notify_configured_emergency_channel', 'retry_until_acknowledged');
    escalations.push({ queue: 'EMERGENCY_RESPONSE', priority: 'CRITICAL', requiresHuman: true });
    return { mode: 'EMERGENCY', actions, holds, escalations, reason: 'Emergency workflow requires responder acknowledgement.' };
  }

  if (HUMAN_REVIEW.has(type)) {
    actions.push('preserve_relevant_evidence', 'restrict_sensitive_data_access', 'pause_affected_workflow');
    escalations.push({ queue: 'AUTHORISED_HUMAN_REVIEW', priority: 'HIGH', requiresHuman: true });
    return { mode: 'HUMAN_REVIEW', actions, holds, escalations, reason: 'Policy requires authorised human judgement.' };
  }

  switch (type) {
    case 'trip_requested': {
      if (!data.driverEligible || !data.vehicleEligible) holds.push('driver_or_vehicle_not_eligible');
      if (!data.navProviderApproved) holds.push('nav_provider_not_approved');
      if (!data.identityServiceReady) holds.push('identity_service_unavailable');
      if (!data.dispatchServiceReady) holds.push('dispatch_service_unavailable');
      if (holds.length) return { mode: 'SAFE_HOLD', actions: ['notify_requester_of_unavailability', 'queue_for_safe_retry'], holds, escalations, reason: 'Required checks did not pass.' };
      actions.push('calculate_fare', 'match_eligible_driver', 'issue_expiring_trip_offer', 'record_dispatch_decision');
      return { mode: 'AUTONOMOUS', actions, holds, escalations, reason: 'All required eligibility and service gates passed.' };
    }
    case 'trip_offer_expired':
      actions.push('close_expired_offer', 'match_next_eligible_driver', 'record_dispatch_decision');
      return { mode: 'AUTONOMOUS', actions, holds, escalations, reason: 'Offer expired; continue matching within policy.' };
    case 'route_deviation_confirmed':
      if (!data.navEngineReady || !data.navProviderApproved) return { mode: 'DEGRADED', actions: ['announce_navigation_unavailable', 'pause_new_trip_offers_if_route_safety_affected'], holds: ['nav_unavailable_or_unapproved'], escalations, reason: 'NAV route service is not available or approved.' };
      actions.push('request_route_recalculation_from_nav', 'announce_safe_route_update', 'record_route_change');
      return { mode: 'AUTONOMOUS', actions, holds, escalations, reason: 'NAV is approved and ready.' };
    case 'trip_completed':
      if (!data.tripStateValid || !data.passengerVerificationSatisfied) return { mode: 'SAFE_HOLD', actions: ['hold_financial_posting', 'request_trip_state_reconciliation'], holds: ['completion_or_verification_not_confirmed'], escalations, reason: 'Completion requirements not met.' };
      actions.push('calculate_final_fare', 'post_idempotent_driver_earnings', 'issue_receipt', 'reconcile_trip_ledger');
      return { mode: 'AUTONOMOUS', actions, holds, escalations, reason: 'Trip completion verified.' };
    case 'provider_status_changed':
      if (!data.navApproved || !data.credentialsCurrent || !data.agreementCurrent) {
        actions.push('block_provider_from_new_assignments', 'reassign_open_work_to_approved_provider', 'notify_provider_and_operations');
        return { mode: 'SAFE_HOLD', actions, holds: ['provider_not_currently_approved'], escalations, reason: 'NAV provider gate failed.' };
      }
      actions.push('refresh_provider_eligibility_cache', 'record_provider_status');
      return { mode: 'AUTONOMOUS', actions, holds, escalations, reason: 'Provider remains approved.' };
    case 'integration_unavailable':
      actions.push('disable_affected_capability', 'retry_with_backoff', 'notify_duty_channel', 'preserve_queue');
      return { mode: 'DEGRADED', actions, holds: [], escalations: [{ queue: 'OPERATIONS_DUTY', priority: 'MEDIUM', requiresHuman: false }], reason: 'Fail safely while the integration recovers.' };
    case 'routine_support_request':
      actions.push('classify_request', 'send_policy_approved_response', 'create_case_if_unresolved');
      return { mode: 'AUTONOMOUS', actions, holds, escalations, reason: 'Routine support can be handled by approved automation.' };
    default:
      return { mode: 'HUMAN_REVIEW', actions: ['preserve_event', 'route_to_unclassified_event_queue'], holds, escalations: [{ queue: 'OPERATIONS_REVIEW', priority: 'MEDIUM', requiresHuman: true }], reason: 'Unknown event type; do not guess.' };
  }
}

module.exports = { decide };
