import { createHash } from "node:crypto";
import type { FortressPrincipal } from "./access-control.js";
import type { AssuranceAction } from "./assurance-gate.js";
import {
  applyGuardianSignal, advanceCycle, createAssuranceCycle, reopenLayers, restartCycle, updateLayer,
  type AssuranceCycle, type LayerUpdate,
} from "./assurance-cycle.js";

export interface AssuranceRepository {
  persist(cycle: AssuranceCycle): Promise<unknown>;
  loadLatest(tenantId: string, cycleId: string): Promise<AssuranceCycle | null>;
}
export interface AssuranceGatePort {
  authorize(input: { principal: FortressPrincipal; tenantId: string; cycleId: string; action: AssuranceAction;
    evidenceDigest?: string; riskAcceptedBy?: string }): Promise<unknown>;
}
export interface GuardianSignal {
  id: string; summary: string; affectedLayerIds: number[]; digest: string; now?: string; signature: string; keyId?: string;
}
export type GuardianSignalVerifier = (input: { tenantId: string; cycleId: string; signal: GuardianSignal }) => Promise<boolean>;

export class FortressAssuranceService {
  constructor(
    private readonly repository: AssuranceRepository,
    private readonly gate: AssuranceGatePort,
    private readonly verifyGuardianSignal: GuardianSignalVerifier,
    private readonly nextCycleId: (cycle: AssuranceCycle) => string = cycle =>
      "fortress-cycle-" + createHash("sha256")
        .update(cycle.tenantId + "|" + cycle.cycleId + "|" + String(cycle.cycleNumber + 1))
        .digest("hex").slice(0, 24),
  ) {}

  async startCycle(principal: FortressPrincipal, tenantId: string, cycleId: string, now?: string): Promise<AssuranceCycle> {
    await this.gate.authorize({ principal, tenantId, cycleId, action: "manage" });
    if (await this.repository.loadLatest(tenantId, cycleId)) throw new Error("FORTRESS assurance cycle ID already exists.");
    const cycle = createAssuranceCycle({ tenantId, cycleId, now });
    await this.repository.persist(cycle);
    return cycle;
  }

  async readCycle(principal: FortressPrincipal, tenantId: string, cycleId: string): Promise<AssuranceCycle | null> {
    await this.gate.authorize({ principal, tenantId, cycleId, action: "read" });
    return this.repository.loadLatest(tenantId, cycleId);
  }

  async setLayer(principal: FortressPrincipal, cycle: AssuranceCycle, layerId: number, update: LayerUpdate): Promise<AssuranceCycle> {
    const action = update.status === "RISK_ACCEPTED" ? "risk_accept" : "manage";
    await this.gate.authorize({
      principal, tenantId: cycle.tenantId, cycleId: cycle.cycleId, action,
      ...(update.riskAcceptedBy ? { riskAcceptedBy: update.riskAcceptedBy } :
        update.status === "RISK_ACCEPTED" ? { riskAcceptedBy: principal.id } : {}),
      ...(update.evidence?.at(-1)?.digest ? { evidenceDigest: update.evidence.at(-1)!.digest } : {}),
    });
    const next = updateLayer(cycle, layerId, {
      ...update,
      ...(update.status === "RISK_ACCEPTED" ? { riskAcceptedBy: principal.id } : {}),
    });
    await this.repository.persist(next);
    return next;
  }

  async reopen(principal: FortressPrincipal, cycle: AssuranceCycle, layerIds: number[], reason: string, now?: string): Promise<AssuranceCycle> {
    await this.gate.authorize({ principal, tenantId: cycle.tenantId, cycleId: cycle.cycleId, action: "manage" });
    const next = reopenLayers(cycle, layerIds, reason, now);
    await this.repository.persist(next);
    return next;
  }

  async handleGuardianSignal(principal: FortressPrincipal, tenantId: string, cycleId: string, signal: GuardianSignal): Promise<AssuranceCycle> {
    const verified = await this.verifyGuardianSignal({ tenantId, cycleId, signal });
    if (!verified) throw new Error("FORTRESS rejected an unauthenticated GUARDIAN signal.");
    await this.gate.authorize({
      principal, tenantId, cycleId, action: "guardian_signal", evidenceDigest: signal.digest,
    });
    const cycle = await this.repository.loadLatest(tenantId, cycleId);
    if (!cycle) throw new Error("FORTRESS assurance cycle was not found for this tenant.");
    const next = applyGuardianSignal(cycle, signal);
    await this.repository.persist(next);
    return next;
  }

  /** Completing layer 12 persists the completed record and immediately creates cycle N+1 at layer 1. */
  async advance(principal: FortressPrincipal, cycle: AssuranceCycle, now?: string): Promise<{
    completedCycle?: AssuranceCycle; activeCycle: AssuranceCycle;
  }> {
    await this.gate.authorize({ principal, tenantId: cycle.tenantId, cycleId: cycle.cycleId, action: "manage" });
    if (cycle.status === "COMPLETED") {
      const nextId = this.nextCycleId(cycle);
      const existing = await this.repository.loadLatest(cycle.tenantId, nextId);
      if (existing) return { activeCycle: existing };
      const activeCycle = restartCycle(cycle, nextId, now);
      await this.repository.persist(activeCycle);
      return { activeCycle };
    }
    const advanced = advanceCycle(cycle, now);
    await this.repository.persist(advanced);
    if (advanced.status !== "COMPLETED") return { activeCycle: advanced };
    const nextId = this.nextCycleId(advanced);
    const existing = await this.repository.loadLatest(advanced.tenantId, nextId);
    if (existing) return { completedCycle: advanced, activeCycle: existing };
    const activeCycle = restartCycle(advanced, nextId, now);
    try {
      await this.repository.persist(activeCycle);
      return { completedCycle: advanced, activeCycle };
    } catch (error) {
      const recovered = await this.repository.loadLatest(advanced.tenantId, nextId);
      if (recovered) return { completedCycle: advanced, activeCycle: recovered };
      throw error;
    }
  }
}
