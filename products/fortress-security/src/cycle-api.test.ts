import assert from 'node:assert/strict';
import { createFortressCycleHandler } from './cycle-api.js';
import { FortressAuthorizedCycleService } from './cycle-access-service.js';
import { FortressCycleService } from './cycle-service.js';
import { PostgresCycleJournal, type CycleJournalDatabase, type CycleJournalEntry } from './cycle-journal.js';

class MemoryDatabase implements CycleJournalDatabase {
  rows: CycleJournalEntry[] = [];
  async appendCycleEntry(input: Parameters<CycleJournalDatabase['appendCycleEntry']>[0]): Promise<CycleJournalEntry> {
    const tenantRows = this.rows.filter(row => row.tenantId === input.tenantId);
    const last = tenantRows.at(-1);
    if ((last?.sequence ?? 0) + 1 !== input.expectedSequence || (last?.entryHash ?? '0'.repeat(64)) !== input.previousHash) throw new Error('stale append');
    const row: CycleJournalEntry = { sequence: input.expectedSequence, tenantId: input.tenantId, actor: input.actor,
      cycleNumber: input.cycleNumber, eventType: input.eventType, state: input.state, ...(input.evidence ? { evidence: input.evidence } : {}), ...(input.completedCycle ? { completedCycle: input.completedCycle } : {}), occurredAt: input.occurredAt,
      previousHash: input.previousHash, entryHash: input.entryHash };
    this.rows.push(row); return row;
  }
  async listCycleEntries(tenantId: string): Promise<CycleJournalEntry[]> {
    return this.rows.filter(row => row.tenantId === tenantId).sort((a, b) => a.sequence - b.sequence);
  }
}
const service = new FortressAuthorizedCycleService(
  new FortressCycleService(new PostgresCycleJournal(new MemoryDatabase())),
  { verify: async () => true },
);
const owner = { id: 'owner-api', tenantId: 'tenant-api', role: 'OWNER' as const, active: true };
const viewer = { id: 'viewer-api', tenantId: 'tenant-api', role: 'VIEWER' as const, active: true };
let session: typeof owner | null = owner;
const handler = createFortressCycleHandler(service, { resolve: async () => session });
let response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'start', occurredAt: '2026-12-28T12:00:00.000Z' }) }));
assert.equal(response.status, 201);
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle'));
assert.equal(response.status, 200);
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'start', unexpected: true }) }));
assert.equal(response.status, 400);
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'advance', input: { reference: 'x', occurredAt: '2026-12-28T12:01:00.000Z', result: 'PASS', actor: 'spoofed' } }) }));
assert.equal(response.status, 400);
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }));
assert.equal(response.status, 400);
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(33000) }));
assert.equal(response.status, 413);
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://attacker.invalid' }, body: JSON.stringify({ action: 'start' }) }));
assert.equal(response.status, 403);
session = viewer;
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle', { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reopen', layer: 'DATA_PROTECTION', reason: 'unauthorized' }) }));
assert.equal(response.status, 403);
session = null;
response = await handler(new Request('https://fortress.invalid/api/fortress/cycle'));
assert.equal(response.status, 401);
console.log('FORTRESS cycle API tests: PASS');
