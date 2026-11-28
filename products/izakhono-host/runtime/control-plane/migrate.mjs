import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'pg';

const DEFAULT_MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const MIGRATION_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;
const LOCK_ID = '731904220261128';

function migrationBody(sql, filename) {
  const beginPattern = /^\s*(?:--[^\n]*\n\s*)*BEGIN\s*;\s*/i;
  const commitPattern = /\s*COMMIT\s*;\s*$/i;
  if (!beginPattern.test(sql) || !commitPattern.test(sql)) {
    throw new Error(\`Migration must be transaction-wrapped with BEGIN/COMMIT: \${filename}\`);
  }
  return sql.replace(beginPattern, '').replace(commitPattern, '');
}

export async function applyMigrations(client, directory = DEFAULT_MIGRATIONS_DIR) {
  const names = (await fs.readdir(directory)).filter(name => MIGRATION_NAME.test(name)).sort();
  await client.query('SELECT pg_advisory_lock($1::bigint)', [LOCK_ID]);
  const applied = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS host_schema_migrations (
        version TEXT PRIMARY KEY,
        checksum_sha256 CHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const existing = await client.query('SELECT version, checksum_sha256 FROM host_schema_migrations');
    const known = new Map(existing.rows.map(row => [row.version, row.checksum_sha256.trim()]));

    for (const filename of names) {
      const sql = await fs.readFile(path.join(directory, filename), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      if (known.has(filename)) {
        if (known.get(filename) !== checksum) {
          throw new Error(`Applied migration checksum mismatch: ${filename}`);
        }
        continue;
      }

      const body = migrationBody(sql, filename);
      await client.query('BEGIN');
      try {
        await client.query(body);
        await client.query(
          'INSERT INTO host_schema_migrations(version, checksum_sha256) VALUES ($1, $2)',
          [filename, checksum],
        );
        await client.query('COMMIT');
        applied.push(filename);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    return { discovered: names.length, applied };
  } finally {
    await client.query('SELECT pg_advisory_unlock($1::bigint)', [LOCK_ID]);
  }
}

async function main() {
  if (process.env.HOST_MIGRATIONS_CONFIRM !== 'APPLY_TO_CONFIGURED_DATABASE') {
    throw new Error('Explicit confirmation required: set HOST_MIGRATIONS_CONFIRM=APPLY_TO_CONFIGURED_DATABASE');
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const result = await applyMigrations(client);
    console.log(JSON.stringify({ ok: true, ...result }));
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(`HOST_MIGRATION_FAILED: ${error.message}`);
    process.exitCode = 1;
  });
}
