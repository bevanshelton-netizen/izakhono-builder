import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const migration = fs.readFileSync(path.join(root, '..', 'migrations', '0032_iz_worker_queue_leases.sql'), 'utf8');

for (const name of [
  'iz_enqueue_autonomy_worker_job',
  'iz_claim_autonomy_worker_job',
  'iz_heartbeat_autonomy_worker_job',
  'iz_complete_autonomy_worker_job',
  'iz_fail_autonomy_worker_job',
]) {
  assert.match(migration, new RegExp(`function public\\.${name}\\b`), `migration must define ${name}`);
}
assert.match(migration, /for update skip locked/i, 'claim must be concurrency-safe');
assert.match(migration, /lease_token = p_lease_token/i, 'mutations must require the active lease token');
assert.match(migration, /lease_token = p_lease_token\s+and lease_expires_at > now\(\)/i, 'heartbeat, completion, and failure must reject expired leases');
assert.match(migration, /auth\.role\(\).*service_role/s, 'RPCs must enforce service-role execution');
assert.equal((migration.match(/set search_path = pg_catalog, public, pg_temp/g) || []).length, 5, 'all security-definer RPCs must use a hardened search path');
assert.match(migration, /grant execute .* to service_role/i, 'RPCs must be granted to service_role');
assert.match(migration, /on conflict \(job_key\) do nothing/i, 'enqueue must be idempotent');
assert.doesNotMatch(migration, /drop table|truncate table|delete from public\.iz_worker_jobs/i, 'migration must not destroy existing queue data');
console.log('[PASS] Durable queue migration contract is additive, idempotent, lease-protected, and service-role-only.');
