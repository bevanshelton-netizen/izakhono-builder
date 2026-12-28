import { createHash, timingSafeEqual } from 'node:crypto';
import type { OnionCycleState } from './onion-cycle.js';

export interface CycleJournalEntry {
  sequence: number;
  tenantId: string;
  actor: string;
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

/** Stable canonical JSON prevents property ordering (including PostgreSQL JSONB ordering) changing a digest. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
}

function digest(value: Omit<CycleJournalEntry, 'entryHash'>): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/**
 * Atomic append contract. Implementations MUST lock the tenant stream, compare
 * expectedSequence and previousHash with the latest committed row, and insert
 * in the same transaction. A stale concurrent writer must fail, never fork.
 */
export interface CycleJournalDatabase {
  appendCycleEntry(input: Omit<CycleJournalEntry, 'sequence' | 'previousHash' | 'entryHash'> & {
    expectedSequence: number;
    previousHash: string;
    entryHash: string;
  }): Promise<CycleJournalEntry>;
  listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]>;
}

export interface PgQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
}
export interface PgConnection {
  query<Row = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<PgQueryResult<Row>>;
  release(): void;
}
export interface PgPool {
  connect(): Promise<PgConnection>;
}
interface JournalRow {
  tenant_id: string;
  actor_id: string;
  sequence: string | number;
  cycle_number: number;
  event_type: CycleJournalEntry['eventType'];
  occurred_at: Date | string;
  state_json: OnionCycleState | string;
  previous_hash: string;
  entry_hash: string;
}

/**
 * Concrete PostgreSQL adapter. Tenant context is transaction-local and
 * parameterized. Advisory transaction locks serialize even the first append
 * where no journal row exists yet. RLS remains an independent tenant boundary.
 */
export class PostgresCycleJournalDatabase implements CycleJournalDatabase {
  constructor(private readonly pool: PgPool) {}

  async appendCycleEntry(input: Parameters<CycleJournalDatabase['appendCycleEntry']>[0]): Promise<CycleJournalEntry> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [input.tenantId]);
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [input.tenantId]);
      const latest = await client.query<{ sequence: string; entry_hash: string }>(
        'SELECT sequence::text, entry_hash FROM fortress_cycle_journal WHERE tenant_id = $1 ORDER BY sequence DESC LIMIT 1',
        [input.tenantId],
      );
      const actualSequence = latest.rows.length ? Number(latest.rows[0].sequence) : 0;
      const actualHash = latest.rows[0]?.entry_hash ?? GENESIS;
      if (actualSequence + 1 !== input.expectedSequence || actualHash !== input.previousHash) {
        throw new Error('Concurrent or stale FORTRESS journal append; reload and retry');
      }
      const inserted = await client.query<JournalRow>(
        `INSERT INTO fortress_cycle_journal
          (tenant_id, actor_id, sequence, cycle_number, event_type, occurred_at, state_json, previous_hash, entry_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
         RETURNING tenant_id, actor_id, sequence, cycle_number, event_type, occurred_at, state_json, previous_hash, entry_hash`,
        [input.tenantId, input.actor, input.expectedSequence, input.cycleNumber, input.eventType, input.occurredAt,
          JSON.stringify(input.state), input.previousHash, input.entryHash],
      );
      await client.query('COMMIT');
      return mapRow(inserted.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]> {
    assertTenant(tenantId);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const result = await client.query<JournalRow>(
        'SELECT tenant_id, actor_id, sequence, cycle_number, event_type, occurred_at, state_json, previous_hash, entry_hash FROM fortress_cycle_journal WHERE tenant_id = $1 ORDER BY sequence ASC',
        [tenantId],
      );
      await client.query('COMMIT');
      return result.rows.map(mapRow);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

function mapRow(row: JournalRow): CycleJournalEntry {
  const state = typeof row.state_json === 'string' ? JSON.parse(row.state_json) as OnionCycleState : row.state_json;
  return {
    sequence: Number(row.sequence),
    tenantId: row.tenant_id,
    actor: row.actor_id,
    cycleNumber: row.cycle_number,
    eventType: row.event_type,
    state,
    occurredAt: row.occurred_at instanceof Date ? row.occurred_at.toISOString() : new Date(row.occurred_at).toISOString(),
    previousHash: row.previous_hash,
    entryHash: row.entry_hash,
  };
}

export function cycleEventType(previous: OnionCycleState | null, next: OnionCycleState): CycleJournalEntry['eventType'] {
  if (!previous) return 'CYCLE_CREATED';
  if (next.reopenCount > previous.reopenCount) return 'LAYER_REOPENED';
  if (next.cycleNumber > previous.cycleNumber) return 'CYCLE_COMPLETED';
  return 'PHASE_RECORDED';
}

export class PostgresCycleJournal implements CycleJournal {
  constructor(private readonly database: CycleJournalDatabase) {}

  async append(input: Omit<CycleJournalEntry, 'sequence' | 'previousHash' | 'entryHash'>): Promise<CycleJournalEntry> {
    assertTenant(input.tenantId);
    if (!input.actor?.trim()) throw new Error('A verified journal actor is required');
    const occurredAtMs = Date.parse(input.occurredAt);
    if (!Number.isFinite(occurredAtMs)) throw new Error('A valid journal timestamp is required');
    const normalizedInput = { ...input, occurredAt: new Date(occurredAtMs).toISOString() };
    const integrity = await this.verify(input.tenantId);
    if (!integrity.valid) throw new Error(`FORTRESS journal integrity failure: ${integrity.reason}`);
    const existing = await this.database.listCycleEntries(input.tenantId);
    const last = existing.at(-1);
    const expectedSequence = (last?.sequence ?? 0) + 1;
    const previousHash = last?.entryHash ?? GENESIS;
    const unsigned = { ...normalizedInput, sequence: expectedSequence, previousHash };
    return this.database.appendCycleEntry({
      ...normalizedInput, expectedSequence, previousHash, entryHash: digest(unsigned),
    });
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
