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
      EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid OR m.roleid = r.oid) AS has_memberships,
      count(c.oid)::int AS protected_tables,
      bool_and(c.relowner <> r.oid AND c.relrowsecurity AND c.relforcerowsecurity) AS all_tables_hardened
    FROM pg_roles r
    LEFT JOIN pg_class c ON c.relname = ANY(ARRAY['fortress_cycle_journal','fortress_session_revocations','fortress_change_approval_consumptions','fortress_guardian_event_consumptions'])
      AND c.relnamespace = 'public'::regnamespace
    WHERE r.rolname = 'fortress_runtime'
    GROUP BY r.oid, r.rolsuper, r.rolbypassrls, r.rolinherit
  `);
  const state = checks.rows[0];
  if (!state || state.rolsuper || state.rolbypassrls || state.rolinherit || state.has_memberships ||
      state.protected_tables !== 4 || !state.all_tables_hardened) {
    throw new Error('FORTRESS database role or row-level security verification failed');
  }
  const privileges = await client.query(`
    SELECT
      has_table_privilege('fortress_runtime','fortress_cycle_journal','SELECT') AS journal_read,
      has_table_privilege('fortress_runtime','fortress_cycle_journal','INSERT') AS journal_insert,
      has_table_privilege('fortress_runtime','fortress_cycle_journal','UPDATE') AS journal_update,
      has_table_privilege('fortress_runtime','fortress_cycle_journal','DELETE') AS journal_delete,
      has_table_privilege('fortress_runtime','fortress_cycle_journal','TRUNCATE') AS journal_truncate,
      has_table_privilege('fortress_runtime','fortress_session_revocations','SELECT') AS revocation_read,
      has_table_privilege('fortress_runtime','fortress_session_revocations','INSERT') AS revocation_insert,
      has_table_privilege('fortress_runtime','fortress_change_approval_consumptions','SELECT') AS approval_read,
      has_table_privilege('fortress_runtime','fortress_change_approval_consumptions','INSERT') AS approval_insert,
      has_table_privilege('fortress_runtime','fortress_guardian_event_consumptions','SELECT') AS guardian_read,
      has_table_privilege('fortress_runtime','fortress_guardian_event_consumptions','INSERT') AS guardian_insert
  `);
  const p = privileges.rows[0];
  if (!p.journal_read || !p.journal_insert || p.journal_update || p.journal_delete || p.journal_truncate ||
      !p.revocation_read || p.revocation_insert || !p.approval_read || !p.approval_insert ||
      !p.guardian_read || !p.guardian_insert) {
    throw new Error('FORTRESS runtime database privileges are not least-privilege');
  }
  process.stdout.write('FORTRESS PostgreSQL migration and runtime-role verification: PASS\n');
} finally {
  client.release();
  await pool.end();
}
