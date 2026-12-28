import assert from 'node:assert/strict';
import { PostgresCycleJournal, type CycleJournalDatabase, type CycleJournalEntry } from './cycle-journal.js';
import { createOnionCycle } from './onion-cycle.js';

class MemoryDatabase implements CycleJournalDatabase {
  rows: CycleJournalEntry[] = [];
  async appendCycleEntry(input: Omit<CycleJournalEntry, 'sequence'>): Promise<CycleJournalEntry> {
    const entry = { ...input, sequence: this.rows.length + 1 };
    this.rows.push(entry);
    return entry;
  }
  async listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]> {
    return this.rows.filter(row => row.tenantId === tenantId);
  }
}
const db = new MemoryDatabase();
const journal = new PostgresCycleJournal(db);
const state = createOnionCycle('2026-12-28T12:00:00.000Z');
const base = {
  tenantId: 'izakhono-owner',
  cycleNumber: 1,
  eventType: 'CYCLE_CREATED' as const,
  state,
  occurredAt: '2026-12-28T12:00:00.000Z',
};
await journal.append(base);
await journal.append({ ...base, eventType: 'PHASE_RECORDED', occurredAt: '2026-12-28T12:01:00.000Z' });
assert.deepEqual(await journal.verify('izakhono-owner'), { valid: true, entries: 2 });
assert.equal((await journal.read('another-tenant')).length, 0);
await assert.rejects(() => journal.read(' '), /tenant identity/);
db.rows[1] = { ...db.rows[1], occurredAt: '2026-12-28T12:02:00.000Z' };
const tampered = await journal.verify('izakhono-owner');
assert.equal(tampered.valid, false);
assert.equal(tampered.reason, 'Entry digest mismatch');
console.log('FORTRESS cycle journal tests: PASS');
