import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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
      'host_idempotency_keys','host_deployments','dns_zones','dns_records','dns_audit_events','dns_delegations',
      'host_schema_migrations',
    ]) assert.ok(tableNames.has(name), `missing table: ${name}`);

    const columns = await client.query(
      "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = $1",
      [schema],
    );
    const columnTypes = new Map(columns.rows.map(row => [`${row.table_name}.${row.column_name}`, row.data_type]));
    for (const key of [
      'host_customers.legal_name','host_domains.auto_renew','host_sites.domain',
      'host_sites.acceptance_json','host_sites.public_live','host_deployments.deployment_json',
      'host_dns_records.ttl','host_mailboxes.address','host_plans.monthly_price_cents',
      'host_subscriptions.plan_id','host_invoices.invoice_number','host_jobs.input_json',
      'host_jobs.result_json','host_audit_events.detail_json','dns_zones.zone_name',
      'dns_records.priority','dns_audit_events.details_json','dns_delegations.verified',
    ]) assert.ok(columnTypes.has(key), `missing compatibility column: ${key}`);
    assert.equal(columnTypes.get('host_domains.auto_renew'), 'boolean');
    assert.equal(columnTypes.get('host_sites.acceptance_json'), 'jsonb');
    assert.equal(columnTypes.get('host_jobs.input_json'), 'jsonb');
    assert.equal(columnTypes.get('host_audit_events.detail_json'), 'jsonb');

    const plan = await client.query("SELECT code, monthly_price_cents, included_mailboxes FROM host_plans WHERE id = 'plan_business'");
    assert.deepEqual(plan.rows[0], { code: 'business', monthly_price_cents: '24900', included_mailboxes: 5 });

    const second = await applyMigrations(client, migrationDir);
    assert.deepEqual(second.applied, []);
    await client.query("INSERT INTO host_customers(id, legal_name) VALUES ('migration-test-customer', 'Migration Test')");
    await client.query("INSERT INTO host_domains(id, customer_id, domain) VALUES ('migration-test-domain', 'migration-test-customer', 'migration-test.example')");
    await client.query("INSERT INTO host_dns_records(id, domain_id, record_type, name, content, ttl) VALUES ('migration-test-dns', 'migration-test-domain', 'A', '@', '192.0.2.10', 1)");
    const legacyTtl = await client.query("SELECT ttl FROM host_dns_records WHERE id = 'migration-test-dns'");
    assert.equal(legacyTtl.rows[0].ttl, 1, 'legacy provider-default TTL must remain importable');
    await client.query("INSERT INTO host_dns_records(id, domain_id, record_type, name, content, ttl) VALUES ('migration-test-dns-long', 'migration-test-domain', 'A', 'archive', '192.0.2.11', 172800)");
    const longTtl = await client.query("SELECT ttl FROM host_dns_records WHERE id = 'migration-test-dns-long'");
    assert.equal(longTtl.rows[0].ttl, 172800, 'legacy DNS TTL values above one day must remain importable');


    const temp = await mkdtemp(path.join(os.tmpdir(), 'izakhono-migration-checksum-'));
    t.after(async () => rm(temp, { recursive: true, force: true }));
    await writeFile(path.join(temp, '0001_probe.sql'), 'BEGIN; CREATE TABLE checksum_probe(id TEXT); COMMIT;');
    await applyMigrations(client, temp);
    await writeFile(path.join(temp, '0001_probe.sql'), 'BEGIN; CREATE TABLE checksum_probe(id TEXT, value TEXT); COMMIT;');
    await assert.rejects(() => applyMigrations(client, temp), /checksum mismatch/);
    await writeFile(path.join(temp, '0001_probe.sql'), 'BEGIN; CREATE TABLE checksum_probe(id TEXT); COMMIT;');
    await writeFile(path.join(temp, '0002_bad.sql'), 'CREATE TABLE malformed_migration(id TEXT);');
    await assert.rejects(() => applyMigrations(client, temp), /transaction-wrapped/);
  } finally {
    await client.query('RESET search_path');
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
