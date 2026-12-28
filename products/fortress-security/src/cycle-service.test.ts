import assert from 'node:assert/strict';
import { FortressCycleService } from './cycle-service.js';
import { PostgresCycleJournal, type CycleJournalDatabase, type CycleJournalEntry } from './cycle-journal.js';
import { FORTRESS_LAYERS, LAYER_PHASES } from './onion-cycle.js';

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
const journal = new PostgresCycleJournal(new MemoryDatabase());
const service = new FortressCycleService(journal);
let result = await service.start('tenant-a', '2026-12-28T12:00:00.000Z');
assert.equal(result.state.cycleNumber, 1);
assert.equal(result.journalSequence, 1);
await assert.rejects(() => service.start('tenant-a'), /already exists/);
for (let layer = 0; layer < FORTRESS_LAYERS.length; layer += 1) {
  for (let phase = 0; phase < LAYER_PHASES.length; phase += 1) {
    const phaseName = LAYER_PHASES[phase];
    result = await service.advance('tenant-a', {
      reference: `evidence-${layer}-${phase}`,
      actor: 'guardian-test',
      occurredAt: '2026-12-28T12:01:00.000Z',
      result: 'PASS',
      ...(phaseName === 'HARDEN' ? { approvalReference: 'change-approved-001' } : {}),
      ...(phaseName === 'VERIFY' ? { dependenciesVerified: true } : {}),
    });
  }
}
assert.equal(result.state.cycleNumber, 2);
assert.equal(result.state.layerIndex, 0);
assert.equal(result.journalSequence, 1 + FORTRESS_LAYERS.length * LAYER_PHASES.length);
result = await service.reopen('tenant-a', 'DATA_PROTECTION', 'New verified advisory', 'guardian');
assert.equal(result.state.layerIndex, 5);
assert.equal(result.state.reopenCount, 1);
assert.equal((await journal.verify('tenant-a')).valid, true);
console.log('FORTRESS cycle service tests: PASS');
