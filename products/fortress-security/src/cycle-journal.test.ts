import assert from 'node:assert/strict';
import { PostgresCycleJournal, type CycleJournalDatabase, type CycleJournalEntry } from './cycle-journal.js';
import { createOnionCycle } from './onion-cycle.js';

class MemoryDatabase implements CycleJournalDatabase {
  rows: CycleJournalEntry[] = [];
  async appendCycleEntry(input: Parameters<CycleJournalDatabase['appendCycleEntry']>[0]): Promise<CycleJournalEntry> {
    const tenantRows = this.rows.filter(row => row.tenantId === input.tenantId);
    const latest = tenantRows.at(-1);
    if ((latest?.sequence ?? 0) + 1 !== input.expectedSequence ||
        (latest?.entryHash ?? '0'.repeat(64)) !== input.previousHash) {
      throw new Error('Concurrent or stale FORTRESS journal append');
    }
    const entry: CycleJournalEntry = {
      sequence: input.expectedSequence,
      tenantId: input.tenantId,
      actor: input.actor,
      cycleNumber: input.cycleNumber,
      eventType: input.eventType,
      state: input.state,
      ...(input.evidence ? { evidence: input.evidence } : {}),
      ...(input.completedCycle ? { completedCycle: input.completedCycle } : {}),
      occurredAt: input.occurredAt,
      previousHash: input.previousHash,
      entryHash: input.entryHash,
    };
    this.rows.push(entry);
    return entry;
  }
  async listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]> {
    return this.rows.filter(row => row.tenantId === tenantId).sort((a, b) => a.sequence - b.sequence);
  }
}
const db = new MemoryDatabase();
const journal = new PostgresCycleJournal(db);
const state = createOnionCycle('2026-12-28T12:00:00.000Z');
const base = {
  tenantId: 'izakhono-owner',
  actor: 'test-operator',
  cycleNumber: 1,
  eventType: 'CYCLE_CREATED' as const,
  state,
  occurredAt: '2026-12-28T12:00:00.000Z',
};
await journal.append(base);
const evidence = { cycleNumber: 1, layer: 'EXTERNAL_EXPOSURE' as const, phase: 'DISCOVER' as const,
  reference: 'scan-1', actor: 'test-operator', occurredAt: '2026-12-28T12:01:00.000Z', result: 'OBSERVED' as const };
await journal.append({ ...base, eventType: 'PHASE_RECORDED', state: { ...state, evidence: [evidence] }, occurredAt: '2026-12-28T14:01:00.000+02:00' });
assert.equal(db.rows[1].state.evidence.length, 0, 'state snapshots must remain compact');
assert.equal(db.rows[1].evidence?.reference, 'scan-1', 'phase evidence is stored once per event');
assert.equal((await journal.read('izakhono-owner'))[1].occurredAt, '2026-12-28T12:01:00.000Z');
const completedState = { ...state, cycleNumber: 2, startedAt: '2026-12-28T12:02:00.000Z', evidence: [evidence],
  completedCycles: [{ cycleNumber: 1, completedAt: '2026-12-28T12:02:00.000Z', evidenceCount: 1 }] };
await journal.append({ ...base, cycleNumber: 2, eventType: 'CYCLE_COMPLETED', state: completedState, occurredAt: '2026-12-28T12:02:00.000Z' });
assert.equal(db.rows[2].state.completedCycles.length, 0, 'completed-cycle history must not be duplicated in state snapshots');
assert.equal(db.rows[2].completedCycle?.cycleNumber, 1, 'completed-cycle summary is stored once');
assert.deepEqual(await journal.verify('izakhono-owner'), { valid: true, entries: 3 });
assert.equal((await journal.read('another-tenant')).length, 0);
await assert.rejects(() => journal.read(' '), /tenant identity/);
await assert.rejects(() => db.appendCycleEntry({
  ...base, expectedSequence: 2, previousHash: 'f'.repeat(64), entryHash: 'a'.repeat(64),
}), /stale FORTRESS journal append/);
db.rows[1] = { ...db.rows[1], occurredAt: '2026-12-28T12:03:00.000Z' };
const tampered = await journal.verify('izakhono-owner');
assert.equal(tampered.valid, false);
assert.equal(tampered.reason, 'Entry digest mismatch');
await assert.rejects(() => journal.append({ ...base, occurredAt: '2026-12-28T12:03:00.000Z' }), /journal integrity failure/);
console.log('FORTRESS cycle journal tests: PASS');
