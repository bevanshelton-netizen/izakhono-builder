import { authorize, type FortressPrincipal } from './access-control.js';
import type { AdvanceInput, FortressLayer } from './onion-cycle.js';
import { FortressCycleService, type CycleServiceResult } from './cycle-service.js';

/** Authenticated application boundary for FORTRESS cycle operations. */
export class FortressAuthorizedCycleService {
  constructor(private readonly cycles: FortressCycleService) {}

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
    return this.cycles.advance(principal.tenantId, { ...input, actor: principal.id });
  }

  async reopen(principal: FortressPrincipal, layer: FortressLayer, reason: string, occurredAt = new Date().toISOString()): Promise<CycleServiceResult> {
    authorize(principal, principal.tenantId, 'cycle:reopen');
    return this.cycles.reopen(principal.tenantId, layer, reason, principal.id, occurredAt);
  }
}
