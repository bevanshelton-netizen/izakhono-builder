import { createHash } from 'node:crypto';
import type { FortressLayer } from './onion-cycle.js';
import type { FortressCycleService, CycleServiceResult } from './cycle-service.js';

export type GuardianSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export interface GuardianSecurityEvent {
  eventId: string;
  tenantId: string;
  assetId: string;
  findingReference: string;
  evidenceDigest: string;
  severity: GuardianSeverity;
  confidence: number;
  occurredAt: string;
  affectedLayer: FortressLayer;
  signature: string;
}

export interface GuardianEventVerifier {
  /** Must verify the event signature against a trusted, rotated GUARDIAN key and atomically consume the event ID/nonce to prevent replay. */
  verify(event: GuardianSecurityEvent): Promise<boolean>;
}

export type GuardianBridgeResult =
  | { accepted: false; reason: 'LOW_SEVERITY' | 'LOW_CONFIDENCE' }
  | { accepted: true; eventId: string; reopened: FortressLayer; journal: CycleServiceResult };

/**
 * Safe GUARDIAN-to-FORTRESS bridge. It only reopens a security-assurance layer;
 * it never performs remediation or changes infrastructure.
 */
export class GuardianCycleBridge {
  constructor(
    private readonly cycles: FortressCycleService,
    private readonly verifier: GuardianEventVerifier,
    private readonly minimumConfidence = 0.9,
  ) {
    if (!Number.isFinite(minimumConfidence) || minimumConfidence < 0.9 || minimumConfidence > 1) {
      throw new Error('GUARDIAN bridge confidence threshold must be between 0.90 and 1.00');
    }
  }

  async receive(event: GuardianSecurityEvent): Promise<GuardianBridgeResult> {
    if (!event.eventId?.trim() || !event.tenantId?.trim() || !event.assetId?.trim() ||
        !event.findingReference?.trim() || !event.signature?.trim()) {
      throw new Error('GUARDIAN event identity, tenant, asset, finding and signature are required');
    }
    if (!/^[a-f0-9]{64}$/i.test(event.evidenceDigest)) {
      throw new Error('GUARDIAN event must carry a SHA-256 evidence digest');
    }
    if (!Number.isFinite(Date.parse(event.occurredAt))) {
      throw new Error('GUARDIAN event timestamp is invalid');
    }
    if (!Number.isFinite(event.confidence) || event.confidence < 0 || event.confidence > 1) {
      throw new Error('GUARDIAN confidence must be between 0 and 1');
    }
    if (!await this.verifier.verify(event)) {
      throw new Error('GUARDIAN event signature verification failed');
    }
    if (event.severity !== 'CRITICAL' && event.severity !== 'HIGH') {
      return { accepted: false, reason: 'LOW_SEVERITY' };
    }
    if (event.confidence < this.minimumConfidence) {
      return { accepted: false, reason: 'LOW_CONFIDENCE' };
    }

    const reason = [
      'Verified GUARDIAN security event',
      `event=${event.eventId}`,
      `asset=${event.assetId}`,
      `finding=${event.findingReference}`,
      `evidence=${event.evidenceDigest}`,
      `severity=${event.severity}`,
      `confidence=${event.confidence}`,
    ].join('; ');
    const journal = await this.cycles.reopen(
      event.tenantId,
      event.affectedLayer,
      reason,
      `GUARDIAN:${event.eventId}`,
      event.occurredAt,
    );
    return { accepted: true, eventId: event.eventId, reopened: event.affectedLayer, journal };
  }
}

/** Stable digest helper for event-envelope integrations and tests. */
export function guardianEventEnvelopeDigest(event: Omit<GuardianSecurityEvent, 'signature'>): string {
  return createHash('sha256').update(JSON.stringify(event)).digest('hex');
}
