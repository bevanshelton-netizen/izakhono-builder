import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is required. No migration was run.');
  process.exit(2);
}
const pool = new Pool({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 10000,
  statement_timeout: 30000,
  application_name: 'izakhono-super-cloud-migrator',
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined
});
const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const lockKey = 'IZAKHONO_SUPER_CLOUD_SCHEMA_V1';

try {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', [lockKey]);
    await client.query(`CREATE TABLE IF NOT EXISTS cloud_schema_migrations (
      migration_name TEXT PRIMARY KEY,
      sha256 CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const files = (await fs.readdir(directory)).filter(name => /^\d+_[a-z0-9_]+\.sql$/.test(name)).sort();
    for (const name of files) {
      const sql = await fs.readFile(path.join(directory, name), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      const prior = await client.query('SELECT sha256 FROM cloud_schema_migrations WHERE migration_name = $1', [name]);
      if (prior.rowCount) {
        if (prior.rows[0].sha256.trim() !== checksum) throw new Error(`Applied migration checksum mismatch: ${name}`);
        console.log(`Already applied: ${name}`);
        continue;
      }
      console.log(`Applying: ${name}`);
      await client.query(sql);
      await client.query(
        'INSERT INTO cloud_schema_migrations (migration_name, sha256) VALUES ($1, $2)',
        [name, checksum]
      );
      console.log(`Applied: ${name}`);
    }
  } finally {
    try { await client.query('SELECT pg_advisory_unlock(hashtext($1))', [lockKey]); } catch {}
    client.release();
  }
} catch (error) {
  console.error(`Migration failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
