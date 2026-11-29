import assert from 'node:assert/strict';
import { D1CommandCentreStore, type D1Database, type D1PreparedStatement } from './d1-store.js';
import type { ProjectRecord } from './index.js';

class Statement implements D1PreparedStatement {
  values: unknown[] = [];
  constructor(readonly sql: string, private readonly db: FakeD1) {}
  bind(...values: unknown[]) { this.values=values; return this; }
  async first<T>() { return null as T | null; }
  async all<T>() { return {results: [] as T[]}; }
}
class FakeD1 implements D1Database {
  batches: D1PreparedStatement[][] = [];
  prepare(sql: string) { return new Statement(sql,this); }
  async batch<T>(statements: D1PreparedStatement[]) { this.batches.push(statements); return [] as T[]; }
}

const db = new FakeD1();
const allowed = new D1CommandCentreStore(db, (actor, action) => actor === 'supervisor-1' && action.endsWith(':write'));
const project: ProjectRecord = {
  id:'PRJ-1',name:'Command Centre',kind:'DIGITAL_PRODUCT',status:'PLANNED',
  ownerId:'owner-1',accountableSupervisorId:'supervisor-1',createdAt:'2026-11-29T00:00:00.000Z',
};
async function main() {\nawait allowed.saveProject(project,'supervisor-1','2026-11-29T01:00:00.000Z');
assert.equal(db.batches.length,1);
assert.equal(db.batches[0].length,2);
assert.match((db.batches[0][1] as Statement).sql,/INSERT INTO cc_audit_events/);

const denied = new D1CommandCentreStore(db, () => false);
await assert.rejects(
  () => denied.saveProject(project,'untrusted','2026-11-29T01:00:00.000Z'),
  /authorization denied/,
);
assert.equal(db.batches.length,1,'denied writes must not reach persistence');

console.log('IZAKHONO Command Centre D1 persistence tests: PASS');\n}\nmain().catch(error => { console.error(error); process.exitCode = 1; });
