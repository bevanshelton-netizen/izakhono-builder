import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { databaseSecurityContract, canVerifyDatabaseRuntime, normalizeDatabaseSecurityPosture, requiredDatabaseSecurityTables } from './services/database-security.mjs';
import { canServeRuntime } from './services/runtime.mjs';

const required = requiredDatabaseSecurityTables();
assert.equal(required.length, 11);
assert.ok(required.includes('node_registry'));
assert.ok(required.includes('node_events'));

const insecure = normalizeDatabaseSecurityPosture({
  source: 'supabase',
  access_mode: 'backend_only',
  tables: Object.fromEntries(required.map((table) => [table, { rls_enabled: table === 'search_index_events' || table === 'search_index_snapshots' }]))
});
assert.equal(insecure.all_required_rls_enabled, false);
assert.equal(insecure.access_mode_valid, true);
assert.equal(insecure.missing_rls.length, 9);
assert.equal(canVerifyDatabaseRuntime(insecure), false);
assert.equal(canServeRuntime('verified', 'healthy', databaseSecurityContract(insecure)), false);

const missingAccessBoundary = databaseSecurityContract({
  source: 'supabase',
  tables: Object.fromEntries(required.map((table) => [table, { rls_enabled: true }]))
});
assert.equal(missingAccessBoundary.all_required_rls_enabled, true);
assert.equal(missingAccessBoundary.access_mode_valid, false);
assert.equal(missingAccessBoundary.ready_for_verified_runtime, false);
assert.equal(canServeRuntime('verified', 'healthy', missingAccessBoundary), false);

const secureInput = {
  source: 'supabase',
  access_mode: 'backend_only',
  tables: Object.fromEntries(required.map((table) => [table, { rls_enabled: true }]))
};
const secure = databaseSecurityContract(secureInput);
assert.equal(secure.all_required_rls_enabled, true);
assert.equal(secure.access_mode_valid, true);
assert.equal(secure.ready_for_verified_runtime, true);
assert.equal(canVerifyDatabaseRuntime(secureInput), true);
assert.equal(canServeRuntime('verified', 'healthy', secure), true);

const publicRuntimeSql = await readFile(new URL('../../supabase/migrations/20261229123000_izakhono_one_public_runtime_status.sql', import.meta.url), 'utf8');
assert.match(publicRuntimeSql, /create or replace function public\\.iz_one_public_runtime_status\\(\\)/i);
assert.match(publicRuntimeSql, /security definer/i);
assert.match(publicRuntimeSql, /set search_path = pg_catalog, public, one, pg_temp/i);
assert.match(publicRuntimeSql, /revoke all on function public\\.iz_one_public_runtime_status\\(\\) from public/i);
assert.match(publicRuntimeSql, /grant execute on function public\\.iz_one_public_runtime_status\\(\\) to anon, authenticated, service_role/i);
assert.doesNotMatch(publicRuntimeSql, /\\b(insert into|update|delete from)\\b/i);
console.log('database-security tests passed');
