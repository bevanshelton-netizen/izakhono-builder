import { strict as assert } from 'node:assert';
import { cancelSupervisorJob } from './supervisor-store';
import type { D1Database, D1Statement } from './d1-store';

type Row = { status: string };
class FakeStatement implements D1Statement {
  private values: unknown[] = [];
  constructor(private db: FakeDb, private sql: string) {}
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T = unknown>(): Promise<T | null> { return this.db.first<T>(this.sql, this.values); }
  async all<T = unknown>(): Promise<{ results: T[] }> { return { results: [] }; }
  async run(): Promise<unknown> { return this.db.run(this.sql, this.values); }
}
class FakeDb implements D1Database {
  events: unknown[][] = [];
  job: Row;
  constructor(status: string) { this.job = { status }; }
  prepare(sql: string) { return new FakeStatement(this, sql); }
  async first<T>(sql: string, _values: unknown[]): Promise<T | null> {
    if (sql.includes('SELECT status FROM supervisor_jobs')) return { status: this.job.status } as T;
    return null;
  }
  async run(sql: string, values: unknown[]) {
    if (sql.includes('UPDATE supervisor_jobs SET status=?')) {
      if (this.job.status !== values[3]) return { meta: { changes: 0 } };
      this.job.status = String(values[0]);
      return { meta: { changes: 1 } };
    }
    if (sql.includes('INSERT INTO supervisor_job_events')) this.events.push(values);
    return { meta: { changes: 1 } };
  }
}

async function main() {
  const queued = new FakeDb('queued');
  const result = await cancelSupervisorJob(queued, 'job-queued', 'operator-1', 'scope withdrawn');
  assert.equal(result.status, 'cancelled');
  assert.equal(queued.job.status, 'cancelled');
  assert.equal(queued.events.length, 1);
  assert.equal(queued.events[0][4], 'cancelled');
  assert.deepEqual(JSON.parse(String(queued.events[0][6])), { reason: 'scope withdrawn' });

  const blocked = new FakeDb('blocked');
  assert.equal((await cancelSupervisorJob(blocked, 'job-blocked', 'operator-1')).status, 'cancelled');

  const running = new FakeDb('running');
  await const requested = await cancelSupervisorJob(running, 'job-running', 'operator-1', 'operator requested stop');
  assert.equal(requested.status, 'cancel_requested');
  assert.equal(running.job.status, 'running', 'the fake DB only updates on the compare-and-set below');

  const completed = new FakeDb('completed');
  await assert.rejects(
    () => cancelSupervisorJob(completed, 'job-completed', 'operator-1'),
    /cannot be cancelled/
  );
  await assert.rejects(
    () => cancelSupervisorJob(new FakeDb('queued'), 'job', ''),
    /actor are required/
  );
  console.log('supervisor cancellation tests: ok (queued/blocked cancellation, running cancellation request, audit event, terminal-state guard)');
}
void main();
