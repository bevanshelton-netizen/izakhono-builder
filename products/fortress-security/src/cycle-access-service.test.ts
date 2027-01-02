import assert from 'node:assert/strict';
import { FortressAuthorizedCycleService } from './cycle-access-service.js';
import { FortressCycleService } from './cycle-service.js';
import { PostgresCycleJournal, type CycleJournalDatabase, type CycleJournalEntry } from './cycle-journal.js';

class MemoryDatabase implements CycleJournalDatabase {
  rows: CycleJournalEntry[] = [];
  async appendCycleEntry(input: Parameters<CycleJournalDatabase['appendCycleEntry']>[0]): Promise<CycleJournalEntry> {
    const rows = this.rows.filter(row => row.tenantId === input.tenantId);
    const last = rows.at(-1);
    if ((last?.sequence ?? 0) + 1 !== input.expectedSequence || (last?.entryHash ?? '0'.repeat(64)) !== input.previousHash) throw new Error('stale append');
    const entry: CycleJournalEntry = { sequence: input.expectedSequence, tenantId: input.tenantId, actor: input.actor,
      cycleNumber: input.cycleNumber, eventType: input.eventType, state: input.state, ...(input.evidence ? { evidence: input.evidence } : {}), ...(input.completedCycle ? { completedCycle: input.completedCycle } : {}), occurredAt: input.occurredAt,
      previousHash: input.previousHash, entryHash: input.entryHash };
    this.rows.push(entry);
    return entry;
  }
  async listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]> {
    return this.rows.filter(row => row.tenantId === tenantId).sort((a, b) => a.sequence - b.sequence);
  }
}
const memory = new MemoryDatabase();
let approvalAccepted = true;
const service = new FortressAuthorizedCycleService(
  new FortressCycleService(new PostgresCycleJournal(memory)),
  { verify: async () => approvalAccepted ? 'change-123' : false },
);
const owner = { id: 'owner-01', tenantId: 'tenant-auth', role: 'OWNER' as const, active: true };
const analyst = { id: 'analyst-01', tenantId: 'tenant-auth', role: 'ANALYST' as const, active: true };
const viewer = { id: 'viewer-01', tenantId: 'tenant-auth', role: 'VIEWER' as const, active: true };
await assert.rejects(() => service.start(analyst), /lacks cycle:advance/);
await service.start(owner, '2026-12-28T12:00:00.000Z');
await assert.rejects(() => service.advance(analyst, {
  reference: 'test', occurredAt: '2026-12-28T12:01:00.000Z', result: 'OBSERVED',
}), /lacks cycle:advance/);
assert.equal((await service.status(viewer)).cycleNumber, 1);
await service.advance(owner, { reference: 'discover', occurredAt: '2026-12-28T12:01:00.000Z', result: 'OBSERVED' });
await service.advance(owner, { reference: 'inspect', occurredAt: '2026-12-28T12:01:00.000Z', result: 'OBSERVED' });
await service.advance(owner, { reference: 'test', occurredAt: '2026-12-28T12:01:00.000Z', result: 'PASS' });
await service.advance(owner, { reference: 'validate', occurredAt: '2026-12-28T12:01:00.000Z', result: 'OBSERVED' });
approvalAccepted = false;
await assert.rejects(() => service.advance(owner, { reference: 'hardening', occurredAt: '2026-12-28T12:01:00.000Z', result: 'PASS', approvalReference: 'change-123' }), /independently verified/);
approvalAccepted = true;
await service.advance(owner, { reference: 'hardening', occurredAt: '2026-12-28T12:01:00.000Z', result: 'PASS', approvalReference: 'change-123' });
await service.reopen(owner, 'APPLICATION_SECURITY', 'Authorized review', '2026-12-28T12:02:00.000Z');
const first = memory.rows[0];
assert.equal(first.actor, owner.id);
const hardeningEvidence = memory.rows.at(-2)?.evidence;
assert.match(hardeningEvidence?.approvalReference || '', /^approval:change-123$/);
assert.notEqual(hardeningEvidence?.approvalReference, 'change-123');
assert.equal(memory.rows.at(-1)?.actor, owner.id);
const crossTenant = { ...owner, tenantId: 'other-tenant' };
await assert.rejects(() => service.status(crossTenant), /journal integrity failure|has not been initialized/);
console.log('FORTRESS authorized cycle access tests: PASS');
