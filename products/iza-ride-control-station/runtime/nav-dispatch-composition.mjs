import { createNavDispatchGate } from './nav-dispatch-gate.mjs'
import { createNavAssignmentVerifier } from './nav-assignment-verifier.mjs'
import { createDispatchOrchestrator } from './dispatch-orchestrator.mjs'

/**
 * Production composition boundary. Both NAV calls are fresh, authenticated
 * and fail closed. The offer writer remains an injected durable adapter.
 */
export function createNavBackedDispatchOrchestrator(config = {}) {
  const shared = {
    baseUrl: config.navBaseUrl,
    dispatchHmacSecret: config.dispatchHmacSecret,
    fetchImpl: config.fetchImpl,
    now: config.now,
    timeoutMs: config.timeoutMs,
  }
  const navGate = createNavDispatchGate(shared)
  const assignmentVerifier = createNavAssignmentVerifier(shared)
  return createDispatchOrchestrator({
    navGate,
    verifyAssignment: request => assignmentVerifier.verify(request),
    createOffer: config.createOffer,
    now: config.now,
    assignmentMaxAgeMs: config.assignmentMaxAgeMs,
  })
}
