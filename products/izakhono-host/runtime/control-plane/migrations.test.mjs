import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Client } from 'pg';
import { applyMigrations } from './migrate.mjs';

const connectionString = process.env.DATABASE_URL;

test('native authority schema applies once, is repeatable, and rejects edited history', { skip: !connectionString }, async t => {
  const client = new Client({ connectionString });
  await client.connect();
  const schema = `host_migration_test_${process.pid}`;
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET search_path TO "${schema}"`);
    const migrationDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'migrations');
    const first = await applyMigrations(client, migrationDir);
    assert.equal(first.applied.length, first.discovered);
    assert.ok(first.discovered >= 1);

    const tables = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = $1",
      [schema],
    );
    const tableNames = new Set(tables.rows.map(row => row.table_name));
    for (const name of [
      'host_customers','host_domains','host_sites','host_dns_records','host_mailboxes',
      'host_plans','host_subscriptions','host_invoices','host_jobs','host_audit_events',
      'host_idempotency_keys','dns_zones','dns_records','dns_audit_events','dns_delegations',
      'host_schema_migrations',
    ]) assert.ok(tableNames.has(name), `missing table: ${name}`);

    const plan = await client.query("SELECT code, monthly_price_cents, included_mailboxes FROM host_plans WHERE id = 'plan_business'");
    assert.deepEqual(plan.rows[0], { code: 'business', monthly_price_cents: '24900', included_mailboxes: 5 });

    const second = await applyMigrations(client, migrationDir);
    assert.deepEqual(second.applied, []);

    const temp = await mkdtemp(path.join(os.tmpdir(), 'izakhono-migration-checksum-'));
    t.after(async () => rm(temp, { recursive: true, force: true }));
    await writeFile(path.join(temp, '0001_probe.sql'), 'BEGIN; CREATE TABLE checksum_probe(id TEXT); COMMIT;');
    await applyMigrations(client, temp);
    await writeFile(path.join(temp, '0001_probe.sql'), 'BEGIN; CREATE TABLE checksum_probe(id TEXT, value TEXT); COMMIT;');
    await assert.rejects(() => applyMigrations(client, temp), /checksum mismatch/);
  } finally {
    await client.query('RESET search_path');
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
