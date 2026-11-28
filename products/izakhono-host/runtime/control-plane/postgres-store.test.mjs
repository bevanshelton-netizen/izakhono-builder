import assert from 'node:assert/strict';
import { Client, Pool } from 'pg';
import test from 'node:test';
import { applyMigrations } from './migrate.mjs';
import { createPostgresStore } from './postgres-store.mjs';

const connectionString = process.env.DATABASE_URL;

test('PostgreSQL site store persists and reloads site and deployment state', { skip: !connectionString }, async () => {
  const admin = new Client({ connectionString });
  await admin.connect();
  const schema = `host_store_test_${process.pid}`;
  let pool;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.query(`SET search_path TO "${schema}"`);
    const { default: fs } = await import('node:fs/promises');
    const { fileURLToPath } = await import('node:url');
    const { dirname, join } = await import('node:path');
    const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
    await applyMigrations(admin, migrationsDir);

    pool = new Pool({ connectionString, options: `-c search_path=${schema}` });
    const store = createPostgresStore(pool);
    const createdAt = '2026-11-28T12:00:00.000Z';
    const site = {
      id: 'site_store_test', customer_id: null, domain: 'store-test.example',
      name: 'store-test.example', source_ref: 'test', runtime: 'izakhono-native',
      status: 'content_ready', public_live: false,
      acceptance: { https: false, dns: false, content: true },
      created_at: createdAt, accepted_at: null,
    };
    const deployment = {
      id: 'dep_store_test', site_id: site.id, action: 'content',
      status: 'verified', file_count: 1, total_bytes: 42, created_at: createdAt,
    };
    await store.saveChanges(site, deployment);
    const found = await store.findSiteByDomain('store-test.example');
    assert.equal(found.domain, site.domain);
    const state = await store.loadState();
    assert.equal(state.sites.length, 1);
    assert.equal(state.sites[0].domain, site.domain);
    assert.equal(state.sites[0].created_at, createdAt);
    assert.deepEqual(state.sites[0].acceptance, site.acceptance);
    assert.deepEqual(state.deployments, [deployment]);
    await store.saveChanges(site, deployment);
    const count = await pool.query('SELECT count(*)::int AS n FROM host_deployments');
    assert.equal(count.rows[0].n, 1, 'deployment upsert must be idempotent');
    await assert.rejects(() => store.saveChanges({
      ...site, id: 'site_transaction_rollback', domain: 'rollback-test.example',
    }, {
      id: 'dep_transaction_rollback', site_id: 'missing-site-reference',
      action: 'test', status: 'verified',
    }));
    const rolledBack = await pool.query("SELECT count(*)::int AS n FROM host_sites WHERE id = 'site_transaction_rollback'");
    assert.equal(rolledBack.rows[0].n, 0, 'site insert must roll back if deployment insert fails');
    assert.equal(await store.health(), true);
  } finally {
    if (pool) await pool.end();
    await admin.query('RESET search_path');
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});
