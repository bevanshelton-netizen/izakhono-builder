const ID = /^[A-Za-z0-9._:-]{1,160}$/
const CATEGORIES = new Set(['standard','executive','shared','access','airport','business'])

function requireId(value, label, min = 1) {
  if (typeof value !== 'string' || value.length < min || value.length > 160 || !ID.test(value)) {
    throw new Error(label + ' is invalid')
  }
}

function validFreshAssignment(result, request, nowMs, maxAgeMs) {
  if (!result || result.verified !== true || result.status !== 'ACTIVE' ||
      result.entity_id !== request.entity_id || result.provider_id !== request.provider_id ||
      result.driver_ref !== request.driver_ref || result.vehicle_ref !== request.vehicle_ref ||
      result.service_category !== request.service_category || typeof result.assignment_id !== 'string') {
    throw new Error('driver/vehicle assignment is not verified; dispatch held')
  }
  const verifiedAt = Date.parse(result.verified_at)
  const expiresAt = Date.parse(result.expires_at)
  if (!Number.isFinite(verifiedAt) || !Number.isFinite(expiresAt) ||
      verifiedAt > nowMs + 5 * 60_000 || nowMs - verifiedAt > maxAgeMs || expiresAt <= nowMs) {
    throw new Error('driver/vehicle assignment verification is stale or expired; dispatch held')
  }
  return Object.freeze({
    assignment_id: result.assignment_id,
    verified_at: new Date(verifiedAt).toISOString(),
    expires_at: new Date(expiresAt).toISOString(),
    source: 'AUTHORITATIVE_ASSIGNMENT_CHECK',
  })
}

/**
 * Server-side dispatch boundary. Provider eligibility and driver/vehicle
 * assignment are both checked immediately before an offer is persisted.
 * No offer is created if either authority is absent, stale or unavailable.
 */
export function createDispatchOrchestrator(config = {}) {
  const navGate = config.navGate
  const verifyAssignment = config.verifyAssignment
  const createOffer = config.createOffer
  const now = config.now || (() => Date.now())
  const assignmentMaxAgeMs = config.assignmentMaxAgeMs ?? 60_000
  if (!navGate || typeof navGate.check !== 'function' ||
      typeof verifyAssignment !== 'function' || typeof createOffer !== 'function') {
    throw new Error('NAV gate, authoritative assignment verifier and durable offer adapter are required')
  }
  if (!Number.isInteger(assignmentMaxAgeMs) || assignmentMaxAgeMs < 1000 || assignmentMaxAgeMs > 300_000) {
    throw new Error('assignment verification max age must be between 1000 and 300000 milliseconds')
  }
  return Object.freeze({
    async createDriverOffer(request) {
      for (const key of ['entity_id','provider_id','driver_ref','vehicle_ref','trip_id','idempotency_key']) {
        requireId(request?.[key], key, key === 'provider_id' || key === 'driver_ref' || key === 'vehicle_ref' ? 8 : 1)
      }
      if (!CATEGORIES.has(request.service_category)) throw new Error('service_category is invalid')
      if (!request.offer || typeof request.offer !== 'object' || Array.isArray(request.offer)) {
        throw new Error('offer payload is required')
      }
      const navAuthorization = await navGate.check({
        entity_id: request.entity_id,
        provider_id: request.provider_id,
        service_category: request.service_category,
      })
      if (!navAuthorization || navAuthorization.eligible !== true ||
          navAuthorization.entity_id !== request.entity_id ||
          navAuthorization.provider_id !== request.provider_id ||
          navAuthorization.source !== 'NAV_LIVE_CHECK') {
        throw new Error('NAV authorization receipt is invalid; dispatch held')
      }
      const assignmentResult = await verifyAssignment({
        entity_id: request.entity_id,
        provider_id: request.provider_id,
        driver_ref: request.driver_ref,
        vehicle_ref: request.vehicle_ref,
        service_category: request.service_category,
      })
      const assignmentAuthorization = validFreshAssignment(
        assignmentResult, request, now(), assignmentMaxAgeMs
      )
      return createOffer({
        entity_id: request.entity_id,
        trip_id: request.trip_id,
        idempotency_key: request.idempotency_key,
        service_category: request.service_category,
        driver_ref: request.driver_ref,
        vehicle_ref: request.vehicle_ref,
        offer: request.offer,
        authorization: {
          nav: navAuthorization,
          assignment: assignmentAuthorization,
        },
      })
    },
  })
}
