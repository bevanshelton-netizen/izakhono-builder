import assert from 'node:assert/strict';
import { createSupabaseRuntimeStore } from './services/supabase-runtime-store.mjs';

const unavailable = createSupabaseRuntimeStore({ url: '', key: '' });
assert.equal(unavailable.contract.available, false);
assert.equal((await unavailable.list()).reason, 'supabase_runtime_store_not_configured');

const calls = [];
const fetchImpl = async (url, options = {}) => {
  calls.push({ url, options });
  return new Response(JSON.stringify([
    { service_slug: 'search', state: 'foundation', health: 'unknown', version: 'v1' },
    { service_slug: 'nav', state: 'verified', health: 'healthy', version: 'v2' },
    { service_slug: null, state: 'verified' },
    { service_slug: 'ignored', state: 'verified' }
  ]), { status: 200, headers: { 'content-type': 'application/json' } });
};

const store = createSupabaseRuntimeStore({
  url: 'https://example.supabase.co/',
  key: 'test-service-role-key',
  fetchImpl
});
assert.equal(store.contract.available, true);
assert.equal(store.contract.table, 'one.service_runtime_state');
assert.equal(store.contract.schema, 'public');
assert.equal(store.contract.transport, 'restricted-service-role-rpc');
assert.equal(store.contract.rpc, 'iz_one_service_runtime_read');
assert.equal(store.contract.access, 'read-only');

const result = await store.list();
assert.equal(result.ok, true);
assert.equal(result.sideEffects, false);
assert.equal(result.rows.length, 3);
assert.equal(result.rows[1].service_slug, 'nav');
assert.equal(result.rows[1].state, 'verified');
assert.deepEqual(result.rows[2].metadata, {});
assert.equal(calls.length, 1);
assert.equal(calls[0].options.method, 'POST');
assert.equal(calls[0].options.headers['accept-profile'], 'public');
assert.equal(calls[0].options.headers['content-profile'], 'public');
assert.equal(calls[0].options.body, '{}');
assert.equal(calls[0].options.headers.apikey, 'test-service-role-key');
assert.match(calls[0].url, /rpc\/iz_one_service_runtime_read$/);
assert.doesNotMatch(calls[0].url, /service_runtime_state\?select=/);

const failed = createSupabaseRuntimeStore({
  url: 'https://example.supabase.co',
  key: 'test',
  fetchImpl: async () => new Response('denied', { status: 403 })
});
const denied = await failed.list();
assert.equal(denied.ok, false);
assert.equal(denied.status, 403);
assert.deepEqual(denied.rows, []);

console.log('supabase runtime store adapter tests passed');
