'use strict';
const assert = require('node:assert/strict');
const { evaluateProviderEligibility } = require('./provider-policy');

function validInput() {
  return {
    evaluatedAt: '2026-12-09T17:00:00.000Z',
    serviceCategory: 'standard',
    provider: { status: 'ACTIVE', checks: {
      identity_or_entity_verified: true, contact_verified: true,
      agreement_current: true, nav_credentials_current: true
    }},
    driver: { status: 'ACTIVE', checks: {
      identity_verified: true, licence_verified: true, terms_accepted: true
    }},
    vehicle: { status: 'ACTIVE', checks: {
      ownership_authority_verified: true, vehicle_licence_current: true,
      insurance_current_and_service_appropriate: true, inspection_passed: true,
      vehicle_identity_matches: true
    }},
    driverVehicleAssignmentVerified: true,
    operatingAreaApproved: true,
    navProviderApproved: true,
    evidenceFreshnessVerified: true
  };
}

{
  const result = evaluateProviderEligibility(validInput());
  assert.equal(result.eligible, true);
  assert.equal(result.decision, 'ELIGIBLE');
}
{
  const input = validInput();
  input.vehicle.checks.insurance_current_and_service_appropriate = false;
  const result = evaluateProviderEligibility(input);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes('vehicle_insurance_current_and_service_appropriate_missing'));
}
{
  const input = validInput();
  input.provider.status = 'SUSPENDED';
  const result = evaluateProviderEligibility(input);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes('provider_status_not_dispatchable'));
}
{
  const input = validInput();
  input.serviceCategory = 'airport';
  const result = evaluateProviderEligibility(input);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes('category_airport_authority_verified_missing'));
}
{
  const input = validInput();
  input.driverVehicleAssignmentVerified = false;
  const result = evaluateProviderEligibility(input);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes('driver_vehicle_assignment_unverified'));
}
{
  const input = validInput();
  input.navProviderApproved = false;
  const result = evaluateProviderEligibility(input);
  assert.equal(result.eligible, false);
  assert.ok(result.reasons.includes('nav_provider_not_approved'));
}
console.log('IZA RIDE provider policy tests passed');
