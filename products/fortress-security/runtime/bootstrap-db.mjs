import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const adminUrl = process.env.FORTRESS_ADMIN_DATABASE_URL;
const runtimePassword = process.env.FORTRESS_DB_PASSWORD;
if (!adminUrl || !runtimePassword || runtimePassword.length < 32) {
  throw new Error('FORTRESS_ADMIN_DATABASE_URL and a 32+ character FORTRESS_DB_PASSWORD are required');
}
const pool = new Pool({ connectionString: adminUrl, max: 1, connectionTimeoutMillis: 5000 });
const client = await pool.connect();
try {
  const role = await client.query("SELECT oid FROM pg_roles WHERE rolname = 'fortress_runtime'");
  if (!role.rowCount) {
    await client.query('CREATE ROLE fortress_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT');
  }
  await client.query('ALTER ROLE fortress_runtime WITH LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT CONNECTION LIMIT 20');
  const passwordDdl = await client.query("SELECT format('ALTER ROLE fortress_runtime PASSWORD %L', $1) AS ddl", [runtimePassword]);
  await client.query(passwordDdl.rows[0].ddl);
  const dbName = (await client.query('SELECT current_database() AS name')).rows[0].name;
  const grantConnect = await client.query("SELECT format('GRANT CONNECT ON DATABASE %I TO fortress_runtime', $1) AS ddl", [dbName]);
  await client.query(grantConnect.rows[0].ddl);
  await client.query('GRANT USAGE ON SCHEMA public TO fortress_runtime');

  const here = path.dirname(fileURLToPath(import.meta.url));
  const migration = await fs.readFile(path.resolve(here, '../migrations/001_fortress_cycle_journal.sql'), 'utf8');
  await client.query(migration);

  const checks = await client.query(`
    SELECT r.rolsuper, r.rolbypassrls, r.rolinherit,
      EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS has_memberships,
      c.relowner = r.oid AS owns_journal,
      c.relrowsecurity, c.relforcerowsecurity
    FROM pg_roles r
    CROSS JOIN pg_class c
    WHERE r.rolname = 'fortress_runtime' AND c.oid = 'fortress_cycle_journal'::regclass
  `);
  const state = checks.rows[0];
  if (!state || state.rolsuper || state.rolbypassrls || state.rolinherit || state.has_memberships ||
      state.owns_journal || !state.relrowsecurity || !state.relforcerowsecurity) {
    throw new Error('FORTRESS database role or row-level security verification failed');
  }
  process.stdout.write('FORTRESS PostgreSQL migration and runtime-role verification: PASS\n');
} finally {
  client.release();
  await pool.end();
}
