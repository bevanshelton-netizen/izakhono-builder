import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const root = path.dirname(fileURLToPath(import.meta.url));
const connectionString = process.env.DATABASE_URL;
assert.ok(connectionString, 'DATABASE_URL must point to a disposable PostgreSQL database');

const pool = new Pool({ connectionString, max: 2 });
try {
  const baseSchema = await fs.readFile(path.join(root, 'schema.sql'), 'utf8');
  await pool.query(baseSchema);

  const migrationRunner = path.join(root, 'migrate.mjs');
  const env = { ...process.env, DATABASE_URL: connectionString };
  const firstRun = execFileSync(process.execPath, [migrationRunner], { env, encoding: 'utf8' });
  assert.match(firstRun, /Applied: 001_cloud_persistence_foundation\.sql/);
  const secondRun = execFileSync(process.execPath, [migrationRunner], { env, encoding: 'utf8' });
  assert.match(secondRun, /Already applied: 001_cloud_persistence_foundation\.sql/);

  const tenantA = (await pool.query(
    "INSERT INTO cloud_tenants (slug, name) VALUES ('tenant-a', 'Tenant A') RETURNING id"
  )).rows[0].id;
  const tenantB = (await pool.query(
    "INSERT INTO cloud_tenants (slug, name) VALUES ('tenant-b', 'Tenant B') RETURNING id"
  )).rows[0].id;
  const projectA = (await pool.query(
    "INSERT INTO cloud_projects (tenant_id, slug, name) VALUES ($1, 'project-a', 'Project A') RETURNING id",
    [tenantA]
  )).rows[0].id;

  const membershipB = (await pool.query(
    "INSERT INTO cloud_memberships (tenant_id, principal_id, role) VALUES ($1, 'principal-b', 'reader') RETURNING id",
    [tenantB]
  )).rows[0].id;
  await assert.rejects(
    pool.query(
      'INSERT INTO cloud_membership_projects (membership_id, tenant_id, project_id) VALUES ($1, $2, $3)',
      [membershipB, tenantB, projectA]
    ),
    error => error.code === '23503'
  );

  await pool.query(
    "INSERT INTO cloud_audit_events (tenant_id, actor_principal_id, action, outcome) VALUES ($1, 'principal-a', 'integration.test', 'success')",
    [tenantA]
  );
  const auditId = (await pool.query("SELECT id FROM cloud_audit_events WHERE action = 'integration.test'")).rows[0].id;
  await assert.rejects(
    pool.query('UPDATE cloud_audit_events SET action = $1 WHERE id = $2', ['tampered', auditId]),
    /append-only/
  );
  await assert.rejects(
    pool.query(
      "INSERT INTO cloud_jobs (tenant_id, job_type, status) VALUES ($1, 'test', 'leased')",
      [tenantA]
    ),
    error => error.code === '23514'
  );

  const migrationCount = await pool.query('SELECT count(*)::int AS count FROM cloud_schema_migrations');
  assert.equal(migrationCount.rows[0].count, 1);
  console.log('SUPER CLOUD disposable PostgreSQL integration tests passed');
} finally {
  await pool.end();
}
