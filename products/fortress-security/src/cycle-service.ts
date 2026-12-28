import {
  advanceOnionCycle, createOnionCycle, reopenLayer,
  type AdvanceInput, type FortressLayer, type OnionCycleState,
} from './onion-cycle.js';
import { cycleEventType, type CycleJournal } from './cycle-journal.js';

export interface CycleServiceResult {
  state: OnionCycleState;
  journalSequence: number;
  journalHash: string;
}

/**
 * Application service used by authenticated GUARDIAN/FORTRESS adapters.
 * The caller is responsible for authorizing tenant, actor, asset scope and
 * change approval before invoking this service.
 */
export class FortressCycleService {
  constructor(private readonly journal: CycleJournal) {}

  async start(tenantId: string, occurredAt = new Date().toISOString(), actor = 'SYSTEM:INITIALIZE'): Promise<CycleServiceResult> {
    const verified = await this.journal.verify(tenantId);
    if (!verified.valid) throw new Error(`FORTRESS journal integrity failure: ${verified.reason}`);
    const entries = await this.journal.read(tenantId);
    if (entries.length) throw new Error('FORTRESS cycle already exists for this tenant');
    const state = createOnionCycle(occurredAt);
    return this.record(tenantId, null, state, actor, occurredAt);
  }

  async status(tenantId: string): Promise<OnionCycleState> {
    return this.latestVerifiedState(tenantId);
  }

  async advance(tenantId: string, input: AdvanceInput): Promise<CycleServiceResult> {
    const previous = await this.latestVerifiedState(tenantId);
    const state = advanceOnionCycle(previous, input);
    return this.record(tenantId, previous, state, input.actor, input.occurredAt);
  }

  async reopen(tenantId: string, layer: FortressLayer, reason: string, actor: string, occurredAt = new Date().toISOString()): Promise<CycleServiceResult> {
    const previous = await this.latestVerifiedState(tenantId);
    const state = reopenLayer(previous, layer, reason);
    return this.record(tenantId, previous, state, actor, occurredAt);
  }

  private async latestVerifiedState(tenantId: string): Promise<OnionCycleState> {
    const verified = await this.journal.verify(tenantId);
    if (!verified.valid) throw new Error(`FORTRESS journal integrity failure: ${verified.reason}`);
    const entries = await this.journal.read(tenantId);
    const latest = entries.at(-1);
    if (!latest) throw new Error('FORTRESS cycle has not been initialized');
    const legacy = [...entries].reverse().find(entry =>
      entry.state.evidence.length > 0 || entry.state.completedCycles.length > 0);
    const legacySequence = legacy?.sequence ?? 0;
    const evidence = [
      ...(legacy?.state.evidence ?? []),
      ...entries.filter(entry => entry.sequence > legacySequence).flatMap(entry => entry.evidence ? [entry.evidence] : []),
    ];
    const completedCycles = [
      ...(legacy?.state.completedCycles ?? []),
      ...entries.filter(entry => entry.sequence > legacySequence).flatMap(entry => entry.completedCycle ? [entry.completedCycle] : []),
    ];
    return { ...latest.state, evidence, completedCycles };
  }

  private async record(tenantId: string, previous: OnionCycleState | null, state: OnionCycleState, actor: string, occurredAt: string): Promise<CycleServiceResult> {
    const entry = await this.journal.append({
      tenantId,
      actor,
      cycleNumber: state.cycleNumber,
      eventType: cycleEventType(previous, state),
      state,
      occurredAt,
    });
    return { state, journalSequence: entry.sequence, journalHash: entry.entryHash };
  }
}
