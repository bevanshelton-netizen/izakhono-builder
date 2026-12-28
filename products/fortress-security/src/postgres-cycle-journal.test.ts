import assert from 'node:assert/strict';
import {
  PostgresCycleJournalDatabase,
  type CycleJournalDatabase,
  type CycleJournalEntry,
  type PgConnection,
  type PgPool,
  type PgQueryResult,
} from './cycle-journal.js';
import { createOnionCycle } from './onion-cycle.js';

class MockPostgres implements PgPool {
  rows: Array<Record<string, unknown>> = [];
  statements: string[] = [];
  async connect(): Promise<PgConnection> {
    const db = this;
    return {
      async query<Row = Record<string, unknown>>(sql: string, values: unknown[] = []): Promise<PgQueryResult<Row>> {
        db.statements.push(sql.trim().replace(/\s+/g, ' '));
        if (sql.includes('SELECT sequence::text, entry_hash')) {
          const latest = db.rows.at(-1);
          return { rows: (latest ? [{ sequence: String(latest.sequence), entry_hash: latest.entry_hash }] : []) as Row[] };
        }
        if (sql.includes('INSERT INTO fortress_cycle_journal')) {
          const row = {
            tenant_id: values[0], actor_id: values[1], sequence: values[2], cycle_number: values[3],
            event_type: values[4], occurred_at: values[5], state_json: values[6],
            evidence_json: values[7], completed_cycle_json: values[8], previous_hash: values[9], entry_hash: values[10],
          };
          db.rows.push(row);
          return { rows: [row as Row] };
        }
        if (sql.includes('FROM fortress_cycle_journal')) return { rows: db.rows as Row[] };
        return { rows: [] };
      },
      release() {},
    };
  }
}

const pg = new MockPostgres();
const adapter = new PostgresCycleJournalDatabase(pg);
const state = createOnionCycle('2026-12-28T12:00:00.000Z');
const input: Parameters<CycleJournalDatabase['appendCycleEntry']>[0] = {
  tenantId: 'tenant-pg',
  actor: 'owner-verified',
  cycleNumber: 1,
  eventType: 'CYCLE_CREATED',
  state,
  evidence: { cycleNumber: 1, layer: 'EXTERNAL_EXPOSURE', phase: 'DISCOVER', reference: 'scan-1', actor: 'owner-verified', occurredAt: '2026-12-28T12:00:00.000Z', result: 'OBSERVED' },
  occurredAt: '2026-12-28T12:00:00.000Z',
  expectedSequence: 1,
  previousHash: '0'.repeat(64),
  entryHash: 'a'.repeat(64),
};
const entry = await adapter.appendCycleEntry(input);
assert.equal(entry.sequence, 1);
assert.equal(entry.actor, 'owner-verified');
assert.equal(entry.evidence?.reference, 'scan-1');
assert.ok(pg.statements.some(sql => sql.includes("set_config('app.tenant_id', $1, true)")));
assert.ok(pg.statements.some(sql => sql.includes('pg_advisory_xact_lock')));
assert.ok(pg.statements.includes('COMMIT'));
const rows = await adapter.listCycleEntries('tenant-pg');
assert.equal(rows.length, 1);
assert.equal(rows[0].tenantId, 'tenant-pg');
assert.equal(rows[0].evidence?.reference, 'scan-1');
await assert.rejects(() => adapter.appendCycleEntry(input), /Concurrent or stale/);
assert.ok(pg.statements.includes('ROLLBACK'));
console.log('FORTRESS PostgreSQL adapter contract tests: PASS');
