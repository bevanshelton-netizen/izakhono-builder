/**
 * FORTRESS recursive onion-cycle engine.
 *
 * This is a deterministic state machine. Persistence, identity, evidence signing,
 * scheduling and execution are supplied by trusted IZAKHONO runtime adapters.
 * It never scans or changes a target itself.
 */
export const FORTRESS_LAYERS = [
  'EXTERNAL_EXPOSURE',
  'NETWORK_PROTECTION',
  'INFRASTRUCTURE_INTEGRITY',
  'IDENTITY_AND_ACCESS',
  'APPLICATION_SECURITY',
  'DATA_PROTECTION',
  'SECRETS_AND_CRYPTOGRAPHY',
  'SOFTWARE_SUPPLY_CHAIN',
  'MONITORING_AND_INTELLIGENCE',
  'INCIDENT_RESPONSE',
  'CONTINUITY_AND_RESILIENCE',
  'GOVERNANCE_AND_ASSURANCE',
] as const;

export type FortressLayer = (typeof FORTRESS_LAYERS)[number];
export const LAYER_PHASES = [
  'DISCOVER',
  'INSPECT',
  'TEST',
  'VALIDATE',
  'HARDEN',
  'RETEST',
  'DOCUMENT',
  'VERIFY',
] as const;
export type LayerPhase = (typeof LAYER_PHASES)[number];
export type EvidenceResult = 'PASS' | 'FAIL' | 'OBSERVED';

export interface LayerEvidence {
  cycleNumber: number;
  layer: FortressLayer;
  phase: LayerPhase;
  reference: string;
  actor: string;
  occurredAt: string;
  result: EvidenceResult;
  approvalReference?: string;
  dependenciesVerified?: boolean;
  notes?: string;
}

export interface CompletedCycle {
  cycleNumber: number;
  completedAt: string;
  evidenceCount: number;
}

export interface OnionCycleState {
  cycleNumber: number;
  layerIndex: number;
  phaseIndex: number;
  status: 'IN_PROGRESS' | 'BLOCKED';
  startedAt: string;
  evidence: LayerEvidence[];
  completedCycles: CompletedCycle[];
  reopenCount: number;
  lastReopenReason?: string;
}

export interface AdvanceInput {
  reference: string;
  actor: string;
  occurredAt: string;
  result: EvidenceResult;
  approvalReference?: string;
  dependenciesVerified?: boolean;
  notes?: string;
}

export function createOnionCycle(startedAt = new Date().toISOString()): OnionCycleState {
  assertTimestamp(startedAt);
  return {
    cycleNumber: 1,
    layerIndex: 0,
    phaseIndex: 0,
    status: 'IN_PROGRESS',
    startedAt,
    evidence: [],
    completedCycles: [],
    reopenCount: 0,
  };
}

export function currentLayer(state: OnionCycleState): FortressLayer {
  const layer = FORTRESS_LAYERS[state.layerIndex];
  if (!layer) throw new Error('Invalid FORTRESS layer index');
  return layer;
}

export function currentPhase(state: OnionCycleState): LayerPhase {
  const phase = LAYER_PHASES[state.phaseIndex];
  if (!phase) throw new Error('Invalid FORTRESS phase index');
  return phase;
}

/**
 * Advances exactly one phase after evidence is supplied. A failed test or
 * retest cannot progress. Hardening requires a separately recorded approval.
 * The final verification of the innermost layer automatically starts the next
 * cycle at the outermost layer; there is no terminal "finished forever" state.
 */
export function advanceOnionCycle(
  state: OnionCycleState,
  input: AdvanceInput,
): OnionCycleState {
  const phase = currentPhase(state);
  const layer = currentLayer(state);
  if (!input.reference.trim() || !input.actor.trim()) {
    throw new Error('Evidence reference and actor are required');
  }
  assertTimestamp(input.occurredAt);
  if (phase === 'HARDEN' && !input.approvalReference?.trim()) {
    throw new Error('Hardening requires a separately recorded approval reference');
  }

  const gateRequiresPass = phase === 'TEST' || phase === 'RETEST' || phase === 'VERIFY' || phase === 'HARDEN';
  const blocked = (gateRequiresPass && input.result !== 'PASS') ||
    (phase === 'VERIFY' && input.dependenciesVerified !== true);

  const evidence: LayerEvidence = {
    cycleNumber: state.cycleNumber,
    layer,
    phase,
    reference: sanitizeAuditText(input.reference.trim()),
    actor: input.actor.trim(),
    occurredAt: input.occurredAt,
    result: input.result,
    ...(input.approvalReference ? { approvalReference: sanitizeAuditText(input.approvalReference) } : {}),
    ...(input.dependenciesVerified !== undefined ? { dependenciesVerified: input.dependenciesVerified } : {}),
    ...(input.notes ? { notes: sanitizeAuditText(input.notes) } : {}),
  };
  const next = { ...state, evidence: [...state.evidence, evidence], status: blocked ? 'BLOCKED' as const : 'IN_PROGRESS' as const };
  if (blocked) return next;
  const nextPhase = state.phaseIndex + 1;
  if (nextPhase < LAYER_PHASES.length) {
    return { ...next, phaseIndex: nextPhase };
  }

  const nextLayer = state.layerIndex + 1;
  if (nextLayer < FORTRESS_LAYERS.length) {
    return { ...next, layerIndex: nextLayer, phaseIndex: 0 };
  }

  const completedAt = input.occurredAt;
  const completedCycles = [
    ...state.completedCycles,
    {
      cycleNumber: state.cycleNumber,
      completedAt,
      evidenceCount: next.evidence.filter(item => item.cycleNumber === state.cycleNumber).length,
    },
  ];
  return {
    ...next,
    cycleNumber: state.cycleNumber + 1,
    layerIndex: 0,
    phaseIndex: 0,
    status: 'IN_PROGRESS',
    startedAt: completedAt,
    completedCycles,
  };
}

/**
 * A finding may invalidate any earlier layer. Reopening always restarts that
 * layer at DISCOVER and retains all prior evidence for the audit trail.
 */
export function reopenLayer(
  state: OnionCycleState,
  layer: FortressLayer,
  reason: string,
): OnionCycleState {
  const index = FORTRESS_LAYERS.indexOf(layer);
  if (index < 0) throw new Error('Unknown FORTRESS layer');
  if (!reason.trim()) throw new Error('A reason is required to reopen a layer');
  return {
    ...state,
    layerIndex: index,
    phaseIndex: 0,
    status: 'IN_PROGRESS',
    reopenCount: state.reopenCount + 1,
    lastReopenReason: sanitizeAuditText(reason.trim()),
  };
}

function sanitizeAuditText(value: string): string {
  return value
    .replace(/\\bBearer\\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/\\b(authorization|password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token)\\b(\\s*[:=]\\s*)[^\\s,;]+/gi, '$1$2[REDACTED]')
    .replace(/([?&](?:token|key|secret|password|auth|signature)=)[^&#\\s]*/gi, '$1[REDACTED]')
    .replace(/\\beyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\b/g, '[REDACTED_JWT]')
    .replace(/\\bAKIA[0-9A-Z]{16}\\b/g, '[REDACTED_ACCESS_KEY]');
}

function assertTimestamp(value: string): void {
  if (!value || !Number.isFinite(Date.parse(value))) {
    throw new Error('A valid ISO-compatible evidence timestamp is required');
  }
}
