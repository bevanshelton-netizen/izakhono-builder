import { createHash } from 'node:crypto';
import { authorize, type FortressPrincipal } from './access-control.js';
import { currentLayer, currentPhase, type AdvanceInput, type FortressLayer } from './onion-cycle.js';
import { FortressCycleService, type CycleServiceResult } from './cycle-service.js';

export interface FortressApprovalVerifier {
  /** Resolve an approval reference against the authoritative change-control ledger; reject self-approval unless policy explicitly permits it. */
  verify(input: {
    tenantId: string;
    requestingPrincipal: FortressPrincipal;
    layer: FortressLayer;
    evidenceReference: string;
    approvalReference: string;
  }): Promise<boolean | string>;
}

/** Authenticated application boundary for FORTRESS cycle operations. */
export class FortressAuthorizedCycleService {
  constructor(
    private readonly cycles: FortressCycleService,
    private readonly approvals: FortressApprovalVerifier,
  ) {}

  async status(principal: FortressPrincipal) {
    authorize(principal, principal.tenantId, 'cycle:read');
    return this.cycles.status(principal.tenantId);
  }

  async start(principal: FortressPrincipal, occurredAt = new Date().toISOString()): Promise<CycleServiceResult> {
    authorize(principal, principal.tenantId, 'cycle:advance');
    return this.cycles.start(principal.tenantId, occurredAt, principal.id);
  }

  async advance(principal: FortressPrincipal, input: Omit<AdvanceInput, 'actor'>): Promise<CycleServiceResult> {
    authorize(principal, principal.tenantId, 'cycle:advance');
    const current = await this.cycles.status(principal.tenantId);
    if (currentPhase(current) === 'HARDEN') {
      const approvalReference = input.approvalReference?.trim();
      const verifiedApproval = approvalReference ? await this.approvals.verify({
        tenantId: principal.tenantId,
        requestingPrincipal: principal,
        layer: currentLayer(current),
        evidenceReference: input.reference,
        approvalReference,
      }) : false;
      if (!verifiedApproval) throw new Error('FORTRESS hardening approval could not be independently verified');
      const safeReference = typeof verifiedApproval === 'string'
        ? `approval:${verifiedApproval}`
        : `sha256:${createHash('sha256').update(approvalReference!).digest('hex')}`;
      return this.cycles.advance(principal.tenantId, { ...input, approvalReference: safeReference, actor: principal.id });
    }
    if (input.approvalReference !== undefined) throw new Error('Approval references are accepted only during HARDEN');
    return this.cycles.advance(principal.tenantId, { ...input, actor: principal.id });
  }

  async reopen(principal: FortressPrincipal, layer: FortressLayer, reason: string, occurredAt = new Date().toISOString()): Promise<CycleServiceResult> {
    authorize(principal, principal.tenantId, 'cycle:reopen');
    return this.cycles.reopen(principal.tenantId, layer, reason, principal.id, occurredAt);
  }
}
