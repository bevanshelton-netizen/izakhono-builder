import assert from 'node:assert/strict';
import { GuardianCycleBridge, type GuardianSecurityEvent } from './guardian-cycle-bridge.js';
import { FortressCycleService } from './cycle-service.js';
import { PostgresCycleJournal, type CycleJournalDatabase, type CycleJournalEntry } from './cycle-journal.js';

class MemoryDatabase implements CycleJournalDatabase {
  rows: CycleJournalEntry[] = [];
  async appendCycleEntry(input: Parameters<CycleJournalDatabase['appendCycleEntry']>[0]): Promise<CycleJournalEntry> {
    const tenantRows = this.rows.filter(row => row.tenantId === input.tenantId);
    const latest = tenantRows.at(-1);
    if ((latest?.sequence ?? 0) + 1 !== input.expectedSequence ||
        (latest?.entryHash ?? '0'.repeat(64)) !== input.previousHash) throw new Error('stale append');
    const entry: CycleJournalEntry = {
      sequence: input.expectedSequence, tenantId: input.tenantId, actor: input.actor, cycleNumber: input.cycleNumber,
      eventType: input.eventType, state: input.state, ...(input.evidence ? { evidence: input.evidence } : {}), ...(input.completedCycle ? { completedCycle: input.completedCycle } : {}), occurredAt: input.occurredAt,
      previousHash: input.previousHash, entryHash: input.entryHash,
    };
    this.rows.push(entry);
    return entry;
  }
  async listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]> {
    return this.rows.filter(row => row.tenantId === tenantId).sort((a, b) => a.sequence - b.sequence);
  }
}
const service = new FortressCycleService(new PostgresCycleJournal(new MemoryDatabase()));
await service.start('tenant-guardian', '2026-12-28T12:00:00.000Z');
let signatureValid = true;
const bridge = new GuardianCycleBridge(service, { verify: async () => signatureValid });
const event: GuardianSecurityEvent = {
  eventId: 'guardian-event-001', tenantId: 'tenant-guardian', assetId: 'service-api',
  findingReference: 'finding-001', evidenceDigest: 'a'.repeat(64), severity: 'CRITICAL',
  confidence: 0.97, occurredAt: '2026-12-28T12:05:00.000Z',
  affectedLayer: 'APPLICATION_SECURITY', signature: 'trusted-signature',
};
const result = await bridge.receive(event);
assert.equal(result.accepted, true);
if (result.accepted) {
  assert.equal(result.reopened, 'APPLICATION_SECURITY');
  assert.equal(result.journal.state.layerIndex, 4);
}
assert.deepEqual(await bridge.receive({ ...event, eventId: 'guardian-low', severity: 'MEDIUM' }), {
  accepted: false, reason: 'LOW_SEVERITY',
});
assert.deepEqual(await bridge.receive({ ...event, eventId: 'guardian-confidence', confidence: 0.89 }), {
  accepted: false, reason: 'LOW_CONFIDENCE',
});
signatureValid = false;
await assert.rejects(() => bridge.receive({ ...event, eventId: 'guardian-forged' }), /signature verification failed/);
assert.throws(() => new GuardianCycleBridge(service, { verify: async () => true }, 0.7), /confidence threshold/);
console.log('FORTRESS GUARDIAN bridge tests: PASS');
