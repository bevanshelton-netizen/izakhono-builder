export const TRIP_STATES = Object.freeze(['requested','dispatching','accepted','driver_arriving','in_progress','completed','cancelled','expired','disputed']);

const TRANSITIONS = Object.freeze({
  requested: new Set(['dispatching','cancelled','expired']),
  dispatching: new Set(['accepted','cancelled','expired']),
  accepted: new Set(['driver_arriving','cancelled']),
  driver_arriving: new Set(['in_progress','cancelled']),
  in_progress: new Set(['completed','disputed']),
  completed: new Set(['disputed']),
  cancelled: new Set(),
  expired: new Set(),
  disputed: new Set()
});

export function assertNavProviderEligible(provider, now = new Date()) {
  if (!provider || provider.status !== 'verified' || provider.agreementStatus !== 'signed') {
    throw new Error('NAV_PROVIDER_NOT_CLEARED');
  }
  if (!Array.isArray(provider.permissions) || !provider.permissions.includes('iza_ride')) {
    throw new Error('NAV_SERVICE_PERMISSION_REQUIRED');
  }
  if (!provider.validUntil || new Date(provider.validUntil).getTime() <= now.getTime()) {
    throw new Error('NAV_PROVIDER_CLEARANCE_EXPIRED');
  }
  if (!provider.lastCheckedAt || now.getTime() - new Date(provider.lastCheckedAt).getTime() > 5 * 60_000) {
    throw new Error('NAV_PROVIDER_STATUS_STALE');
  }
  return true;
}

export function assertPassengerEligible(passenger) {
  if (!passenger || passenger.status !== 'active' || passenger.identityStatus !== 'verified') {
    throw new Error('PASSENGER_IDENTITY_NOT_VERIFIED');
  }
  return true;
}

export function quoteFare({ baseFareMinor, distanceKm, durationMinutes, perKmMinor, perMinuteMinor, minimumFareMinor, surgeMultiplier = 1 }) {
  const values = [baseFareMinor,distanceKm,durationMinutes,perKmMinor,perMinuteMinor,minimumFareMinor,surgeMultiplier];
  if (values.some(v => !Number.isFinite(v) || v < 0) || !Number.isSafeInteger(baseFareMinor) ||
      !Number.isSafeInteger(perKmMinor) || !Number.isSafeInteger(perMinuteMinor) || !Number.isSafeInteger(minimumFareMinor) ||
      surgeMultiplier < 1 || surgeMultiplier > 3) throw new Error('INVALID_FARE_INPUT');
  const raw = baseFareMinor + Math.ceil(distanceKm * perKmMinor) + Math.ceil(durationMinutes * perMinuteMinor);
  const total = Math.max(minimumFareMinor, Math.ceil(raw * surgeMultiplier));
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error('INVALID_FARE_TOTAL');
  return { currency: 'ZAR', amountMinor: total };
}

export function transitionTrip(current, next) {
  if (!TRANSITIONS[current] || !TRANSITIONS[current].has(next)) throw new Error('INVALID_TRIP_TRANSITION');
  return next;
}

export function calculateSettlement({ grossFareMinor, commissionBps, tipMinor = 0 }) {
  if (!Number.isSafeInteger(grossFareMinor) || grossFareMinor <= 0 ||
      !Number.isSafeInteger(commissionBps) || commissionBps < 0 || commissionBps > 3000 ||
      !Number.isSafeInteger(tipMinor) || tipMinor < 0) throw new Error('INVALID_SETTLEMENT_INPUT');
  const commissionMinor = Math.floor(grossFareMinor * commissionBps / 10_000);
  return {
    currency: 'ZAR',
    grossFareMinor,
    commissionMinor,
    driverFareEarningMinor: grossFareMinor - commissionMinor,
    driverTipMinor: tipMinor,
    driverTotalCreditMinor: grossFareMinor - commissionMinor + tipMinor
  };
}
