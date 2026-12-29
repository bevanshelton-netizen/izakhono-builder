import assert from 'node:assert/strict';
import { createSupabaseRuntimeStore } from './services/supabase-runtime-store.mjs';

const unavailable = createSupabaseRuntimeStore({ url: '', key: '', edgeUrl: '', anonKey: '' });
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

const edgeCalls = [];
const edgeStore = createSupabaseRuntimeStore({
  url: '',
  key: '',
  edgeUrl: 'https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api?runtime_status=1',
  anonKey: 'sb_publishable_test_key',
  fetchImpl: async (url, options = {}) => {
    edgeCalls.push({ url, options });
    return new Response(JSON.stringify({ ok: true, source: 'supabase', read_only: true, runtime: [
      { service_slug: 'search', state: 'foundation', health: 'unknown', version: 'v1', last_check_at: null },
      { service_slug: 'nav', state: 'verified', health: 'healthy', version: 'v2', last_check_at: '2026-12-29T00:00:00Z' }
    ] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
});
assert.equal(edgeStore.contract.available, true);
assert.equal(edgeStore.contract.transport, 'public-sanitized-edge-status');
assert.equal(edgeStore.contract.access, 'public-sanitized-read-only');
assert.equal(edgeStore.contract.secretConfigured, false);
const edgeResult = await edgeStore.list();
assert.equal(edgeResult.ok, true);
assert.equal(edgeResult.source, 'supabase-edge-status');
assert.equal(edgeResult.sideEffects, false);
assert.equal(edgeResult.rows.length, 2);
assert.equal(edgeResult.rows[1].state, 'verified');
assert.deepEqual(edgeResult.rows[1].metadata, {});
assert.equal(edgeCalls.length, 1);
assert.equal(edgeCalls[0].options.method, 'GET');
assert.equal(edgeCalls[0].options.headers.apikey, 'sb_publishable_test_key');
assert.equal(edgeCalls[0].options.headers.authorization, 'Bearer sb_publishable_test_key');
assert.match(edgeCalls[0].url, /runtime_status=1$/);

const failingEdgeStore = createSupabaseRuntimeStore({
  url: '', key: '',
  edgeUrl: 'https://example.invalid/runtime_status=1',
  anonKey: 'sb_publishable_test_key',
  fetchImpl: async () => new Response(JSON.stringify({ ok: false, error: 'runtime_status_unavailable', database_status: 503, database_reason: 'node_control_database_not_configured' }), { status: 503 })
});
const failingEdge = await failingEdgeStore.list();
assert.equal(failingEdge.ok, false);
assert.equal(failingEdge.status, 503);
assert.equal(failingEdge.errorCode, 'node_control_database_not_configured');
assert.equal(failingEdge.databaseStatus, 503);

const rpcCalls = [];
const publicRpcStore = createSupabaseRuntimeStore({
  url: '', key: '',
  publicRpcUrl: 'https://yfawrenhudjomhnglfhq.supabase.co/rest/v1/rpc/iz_one_public_runtime_status',
  anonKey: 'sb_publishable_test_key',
  fetchImpl: async (url, options = {}) => {
    rpcCalls.push({ url, options });
    return new Response(JSON.stringify({ ok: true, source: 'supabase', read_only: true, runtime: [
      { service_slug: 'search', state: 'foundation', health: 'unknown', version: 'v1', last_check_at: null }
    ] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
});
assert.equal(publicRpcStore.contract.transport, 'public-sanitized-rpc');
assert.equal(publicRpcStore.contract.access, 'public-sanitized-read-only');
const publicRpcResult = await publicRpcStore.list();
assert.equal(publicRpcResult.ok, true);
assert.equal(publicRpcResult.source, 'supabase-public-rpc');
assert.equal(publicRpcResult.rows[0].service_slug, 'search');
assert.equal(rpcCalls[0].options.method, 'POST');
assert.equal(rpcCalls[0].options.body, '{}');
assert.equal(rpcCalls[0].options.headers.apikey, 'sb_publishable_test_key');
assert.match(rpcCalls[0].url, /iz_one_public_runtime_status$/);
