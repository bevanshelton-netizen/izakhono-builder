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
    await admin.query("INSERT INTO host_customers(id,legal_name,trading_name,email) VALUES ('customer_store_test','Store Test Ltd','Store Test','store@example.test')");
    await admin.query("INSERT INTO host_domains(id,customer_id,domain) VALUES ('domain_store_test','customer_store_test','store.example.test')");
    await admin.query("INSERT INTO host_invoices(id,customer_id,invoice_number,amount_cents) VALUES ('invoice_store_test','customer_store_test','STORE-001',54800)");
    await admin.query("INSERT INTO host_jobs(id,customer_id,job_type,target_id,input_json) VALUES ('job_store_test','customer_store_test','dns_apply','domain_store_test','{\"domain\":\"store.example.test\"}'::jsonb)");
    await store.saveChanges(site, deployment);
    const found = await store.findSiteByDomain('store-test.example');
    assert.equal(found.domain, site.domain);
    const state = await store.loadState();
    assert.equal(state.sites.length, 1);
    assert.equal(state.sites[0].domain, site.domain);
    assert.equal(state.sites[0].created_at, createdAt);
    assert.deepEqual(state.sites[0].acceptance, site.acceptance);
    assert.deepEqual(state.deployments, [deployment]);
    const customers = await store.listCustomers();
    assert.equal(customers.length, 1);
    assert.equal(customers[0].legal_name, 'Store Test Ltd');
    const domains = await store.listDomains();
    assert.equal(domains.length, 1);
    assert.equal(domains[0].domain, 'store.example.test');
    assert.equal(domains[0].dns_provider, 'pending-owned-dns');
    const jobs = await store.listJobs();
    assert.equal(jobs.length, 1);
    assert.deepEqual(JSON.parse(jobs[0].input_json), { domain: 'store.example.test' });
    const dashboard = await store.dashboard();
    assert.deepEqual(dashboard.metrics, {
      customers: 1, domains: 1, sites: 1, active_jobs: 1, unpaid_invoices: 1,
    });
    assert.equal(dashboard.latest.customer.id, 'customer_store_test');

    const onboardingInput = {
      legal_name: 'Onboarding Test (Pty) Ltd', trading_name: 'Onboarding Test',
      domain: 'onboard.example.test', email: 'owner@onboard.example.test',
      phone: '+27110000000', source_ref: 'ci-test',
    };
    const onboarded = await store.onboardCustomer(onboardingInput, 'onboard-test-key-001');
    assert.equal(onboarded.status, 201);
    assert.equal(onboarded.replayed, false);
    assert.equal(onboarded.body.mailboxes.length, 5);
    const replay = await store.onboardCustomer(onboardingInput, 'onboard-test-key-001');
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.body, onboarded.body);
    await assert.rejects(
      () => store.onboardCustomer({ ...onboardingInput, domain: 'different.example.test' }, 'onboard-test-key-001'),
      error => error.statusCode === 409,
    );
    const onboardCounts = await pool.query(`
      SELECT
        (SELECT count(*)::int FROM host_customers WHERE id = $1) AS customers,
        (SELECT count(*)::int FROM host_domains WHERE customer_id = $1) AS domains,
        (SELECT count(*)::int FROM host_sites WHERE customer_id = $1) AS sites,
        (SELECT count(*)::int FROM host_mailboxes WHERE customer_id = $1) AS mailboxes,
        (SELECT count(*)::int FROM host_subscriptions WHERE customer_id = $1) AS subscriptions,
        (SELECT count(*)::int FROM host_invoices WHERE customer_id = $1) AS invoices,
        (SELECT count(*)::int FROM host_jobs WHERE customer_id = $1) AS jobs,
        (SELECT count(*)::int FROM host_audit_events WHERE customer_id = $1) AS audit_events
    `, [onboarded.body.customer_id]);
    assert.deepEqual(onboardCounts.rows[0], {
      customers: 1, domains: 1, sites: 1, mailboxes: 5,
      subscriptions: 1, invoices: 1, jobs: 3, audit_events: 1,
    });
    const nativeDns = await pool.query(
      'SELECT dns_provider FROM host_domains WHERE id=$1',
      [onboarded.body.domain_id],
    );
    assert.equal(nativeDns.rows[0].dns_provider, 'pending-owned-dns');

    const updatedJob = await store.updateJobStatus('job_store_test', 'verified', { operator: 'ci-test' });
    assert.equal(updatedJob.status, 'verified');
    assert.deepEqual(JSON.parse(updatedJob.result_json), { operator: 'ci-test' });
    assert.equal(await store.updateJobStatus('missing-job', 'failed'), null);
    const jobAudit = await pool.query(
      "SELECT count(*)::int AS n FROM host_audit_events WHERE customer_id='customer_store_test' AND event_type='job.status_changed'",
    );
    assert.equal(jobAudit.rows[0].n, 1, 'job status changes must produce an audit event');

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
