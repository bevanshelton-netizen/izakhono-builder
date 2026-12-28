import { createHash, timingSafeEqual } from 'node:crypto';
import type { OnionCycleState, LayerEvidence } from './onion-cycle.js';

export interface CycleJournalEntry {
  sequence: number;
  tenantId: string;
  cycleNumber: number;
  eventType: 'CYCLE_CREATED' | 'PHASE_RECORDED' | 'LAYER_REOPENED' | 'CYCLE_COMPLETED';
  state: OnionCycleState;
  occurredAt: string;
  previousHash: string;
  entryHash: string;
}

export interface CycleJournal {
  append(input: Omit<CycleJournalEntry, 'sequence' | 'previousHash' | 'entryHash'>): Promise<CycleJournalEntry>;
  read(tenantId: string): Promise<CycleJournalEntry[]>;
  verify(tenantId: string): Promise<{ valid: boolean; entries: number; reason?: string }>;
}

const GENESIS = '0'.repeat(64);

function digest(value: Omit<CycleJournalEntry, 'entryHash'>): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * PostgreSQL-backed adapter contract. The host must implement appendCycleEntry
 * as a serializable transaction with a tenant-scoped row lock and unique
 * (tenant_id, sequence), and must deny UPDATE/DELETE to the application role.
 */
export interface CycleJournalDatabase {
  appendCycleEntry(input: Omit<CycleJournalEntry, 'sequence' | 'previousHash' | 'entryHash'> & {
    previousHash: string;
    entryHash: string;
  }): Promise<CycleJournalEntry>;
  listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]>;
}

export class PostgresCycleJournal implements CycleJournal {
  constructor(private readonly database: CycleJournalDatabase) {}

  async append(input: Omit<CycleJournalEntry, 'sequence' | 'previousHash' | 'entryHash'>): Promise<CycleJournalEntry> {
    assertTenant(input.tenantId);
    const existing = await this.database.listCycleEntries(input.tenantId);
    const last = existing.at(-1);
    const previousHash = last?.entryHash ?? GENESIS;
    const candidate = {
      ...input,
      sequence: (last?.sequence ?? 0) + 1,
      previousHash,
    };
    return this.database.appendCycleEntry({ ...input, previousHash, entryHash: digest(candidate) });
  }

  async read(tenantId: string): Promise<CycleJournalEntry[]> {
    assertTenant(tenantId);
    return this.database.listCycleEntries(tenantId);
  }

  async verify(tenantId: string): Promise<{ valid: boolean; entries: number; reason?: string }> {
    const entries = await this.read(tenantId);
    let previousHash = GENESIS;
    let sequence = 0;
    for (const entry of entries) {
      sequence += 1;
      if (entry.sequence !== sequence) return { valid: false, entries: entries.length, reason: 'Journal sequence gap or reordering' };
      if (entry.tenantId !== tenantId) return { valid: false, entries: entries.length, reason: 'Tenant boundary violation' };
      if (entry.previousHash !== previousHash) return { valid: false, entries: entries.length, reason: 'Previous-entry hash mismatch' };
      const { entryHash, ...unsigned } = entry;
      if (!safeEqual(entryHash, digest(unsigned))) return { valid: false, entries: entries.length, reason: 'Entry digest mismatch' };
      previousHash = entryHash;
    }
    return { valid: true, entries: entries.length };
  }
}

function assertTenant(tenantId: string): void {
  if (!tenantId || !tenantId.trim() || tenantId.length > 200) throw new Error('A valid tenant identity is required');
}

/** Utility to produce journal event metadata without storing credentials or raw secrets. */
export function cycleEventType(previous: OnionCycleState | null, next: OnionCycleState): CycleJournalEntry['eventType'] {
  if (!previous) return 'CYCLE_CREATED';
  if (next.reopenCount > previous.reopenCount) return 'LAYER_REOPENED';
  if (next.cycleNumber > previous.cycleNumber) return 'CYCLE_COMPLETED';
  return 'PHASE_RECORDED';
}
