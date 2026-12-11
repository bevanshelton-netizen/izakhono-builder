import { createNavDispatchGate } from './nav-dispatch-gate.mjs'
import { createNavAssignmentVerifier } from './nav-assignment-verifier.mjs'
import { createDispatchOrchestrator } from './dispatch-orchestrator.mjs'

/**
 * Dispatch composition across two distinct authorities:
 * public/private NAV eligibility API and private Control Station registry.
 * The offer writer remains an injected durable adapter.
 */
export function createNavBackedDispatchOrchestrator(config = {}) {\n  if (!config.navDispatchHmacSecret || !config.registryDispatchHmacSecret || config.navDispatchHmacSecret === config.registryDispatchHmacSecret) {\n    throw new Error('NAV and private registry require distinct dispatch HMAC secrets')\n  }
  const shared = {
    dispatchHmacSecret: config.navDispatchHmacSecret,
    fetchImpl: config.fetchImpl,
    now: config.now,
    timeoutMs: config.timeoutMs,
  }
  const navGate = createNavDispatchGate({
    ...shared,
    baseUrl: config.navBaseUrl,
  })
  const assignmentVerifier = createNavAssignmentVerifier({
    ...shared,
    dispatchHmacSecret: config.registryDispatchHmacSecret,
    baseUrl: config.registryBaseUrl,
  })
  return createDispatchOrchestrator({
    navGate,
    verifyAssignment: request => assignmentVerifier.verify(request),
    createOffer: config.createOffer,
    now: config.now,
    assignmentMaxAgeMs: config.assignmentMaxAgeMs,
  })
}
