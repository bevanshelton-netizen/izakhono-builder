'use strict';

// Pure eligibility policy. Evidence verification and dispatch are performed by
// authenticated NAV/provider-registry adapters, never by this module itself.
const MANDATORY_PROVIDER_EVIDENCE = [
  'identity_or_entity_verified',
  'contact_verified',
  'agreement_current',
  'nav_credentials_current'
];
const MANDATORY_DRIVER_EVIDENCE = [
  'identity_verified',
  'licence_verified',
  'terms_accepted'
];
const MANDATORY_VEHICLE_EVIDENCE = [
  'ownership_authority_verified',
  'vehicle_licence_current',
  'insurance_current_and_service_appropriate',
  'inspection_passed',
  'vehicle_identity_matches'
];

const CATEGORY_EVIDENCE = {
  standard: [],
  executive: ['executive_category_passed'],
  shared: ['shared_capacity_verified'],
  access: ['accessibility_configuration_verified', 'accessibility_training_verified'],
  airport: ['airport_authority_verified', 'luggage_capacity_verified'],
  business: ['business_service_terms_accepted']
};

const NON_DISPATCHABLE = new Set([
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'INSPECTION_REQUIRED',
  'SUSPENDED', 'REJECTED', 'EXPIRED'
]);

function missingFlags(record, required) {
  return required.filter((key) => record?.checks?.[key] !== true);
}

function evaluateProviderEligibility(input = {}) {
  const reasons = [];
  const provider = input.provider || {};
  const driver = input.driver || {};
  const vehicle = input.vehicle || {};
  const category = String(input.serviceCategory || '').toLowerCase();

  if (!Object.prototype.hasOwnProperty.call(CATEGORY_EVIDENCE, category)) {
    reasons.push('service_category_unknown');
  }
  if (NON_DISPATCHABLE.has(provider.status)) reasons.push('provider_status_not_dispatchable');
  if (NON_DISPATCHABLE.has(driver.status)) reasons.push('driver_status_not_dispatchable');
  if (NON_DISPATCHABLE.has(vehicle.status)) reasons.push('vehicle_status_not_dispatchable');

  for (const key of missingFlags(provider, MANDATORY_PROVIDER_EVIDENCE)) reasons.push('provider_' + key + '_missing');
  for (const key of missingFlags(driver, MANDATORY_DRIVER_EVIDENCE)) reasons.push('driver_' + key + '_missing');
  for (const key of missingFlags(vehicle, MANDATORY_VEHICLE_EVIDENCE)) reasons.push('vehicle_' + key + '_missing');

  const categoryChecks = CATEGORY_EVIDENCE[category] || [];
  for (const key of categoryChecks) {
    if (vehicle?.checks?.[key] !== true) reasons.push('category_' + key + '_missing');
  }

  if (provider.status !== 'ACTIVE') reasons.push('provider_not_active');
  if (driver.status !== 'ACTIVE') reasons.push('driver_not_active');
  if (vehicle.status !== 'ACTIVE') reasons.push('vehicle_not_active');
  if (input.driverVehicleAssignmentVerified !== true) reasons.push('driver_vehicle_assignment_unverified');
  if (input.operatingAreaApproved !== true) reasons.push('operating_area_not_approved');
  if (input.navProviderApproved !== true) reasons.push('nav_provider_not_approved');
  if (input.evidenceFreshnessVerified !== true) reasons.push('evidence_freshness_not_verified');

  const uniqueReasons = [...new Set(reasons)];
  return {
    eligible: uniqueReasons.length === 0,
    decision: uniqueReasons.length === 0 ? 'ELIGIBLE' : 'SAFE_HOLD',
    reasons: uniqueReasons,
    evaluated_at: input.evaluatedAt || null,
    policy_version: 'iza-ride-provider-policy-1.0'
  };
}

module.exports = {
  CATEGORY_EVIDENCE,
  MANDATORY_DRIVER_EVIDENCE,
  MANDATORY_PROVIDER_EVIDENCE,
  MANDATORY_VEHICLE_EVIDENCE,
  evaluateProviderEligibility
};
