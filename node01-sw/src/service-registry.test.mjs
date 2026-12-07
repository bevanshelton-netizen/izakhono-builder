import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceRegistry } from './service-registry.mjs';

test('NAV is registered against the stable NODE01 identity without requiring NODE01 compute', () => {
  const registry = createServiceRegistry({ engineUrl: '' });
  const [service] = registry.list();
  assert.equal(service.id, 'izakhono-nav');
  assert.equal(service.logical_node_id, 'NODE01');
  assert.equal(service.required_node01, false);
  assert.equal(service.execution_mode, 'independent-service');
  assert.equal(service.status, 'not_configured');
});

test('NAV health is explicitly not configured when no engine URL is supplied', async () => {
  const registry = createServiceRegistry({ engineUrl: '' });
  const result = await registry.health('izakhono-nav');
  assert.equal(result.status, 'not_configured');
  assert.equal(result.healthy, false);
  assert.equal(result.required_node01, false);
});

test('NAV health accepts only a fully ready owned engine identity', async () => {
  const registry = createServiceRegistry({
    engineUrl: 'http://nav-engine:8788/',
    fetchImpl: async (url, options) => {
      assert.equal(String(url), 'http://nav-engine:8788/api/health');
      assert.equal(options.method, 'GET');
      return {
        ok: true,
        async json() {
          return {
            product: 'IZAKHONO NAV ENGINE',
            ready: true,
            runtimeId: 'NAV-OWNED-01',
            releaseId: 'release-123',
            routing: 'ready',
            search: 'ready',
            tiles: 'ready',
            node01Required: false
          };
        }
      };
    }
  });
  const result = await registry.health('izakhono-nav');
  assert.equal(result.status, 'ready');
  assert.equal(result.healthy, true);
  assert.equal(result.runtime_id, 'NAV-OWNED-01');
  assert.equal(result.release_id, 'release-123');
});

test('NAV health reports degraded when any required engine dependency is unavailable', async () => {
  const registry = createServiceRegistry({
    engineUrl: 'http://nav-engine:8788',
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return {
          product: 'IZAKHONO NAV ENGINE',
          ready: true,
          routing: 'ready',
          search: 'ready',
          tiles: 'unavailable',
          node01Required: false
        };
      }
    })
  });
  const result = await registry.health('izakhono-nav');
  assert.equal(result.status, 'degraded');
  assert.equal(result.healthy, false);
});

test('NAV health reports unavailable without leaking probe errors', async () => {
  const registry = createServiceRegistry({
    engineUrl: 'https://nav.example',
    fetchImpl: async () => { throw new Error('sensitive internal detail'); }
  });
  const result = await registry.health('izakhono-nav');
  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'health_probe_failed');
  assert.equal('error' in result, false);
});

test('unknown services are not registered', async () => {
  const registry = createServiceRegistry({ engineUrl: '' });
  assert.equal(registry.get('unknown'), null);
  assert.equal(await registry.health('unknown'), null);
});

test('NAV engine URL rejects unsafe URL forms', () => {
  assert.throws(() => createServiceRegistry({ engineUrl: 'file:///etc/passwd' }));
  assert.throws(() => createServiceRegistry({ engineUrl: 'https://user:pass@nav.example' }));
  assert.throws(() => createServiceRegistry({ engineUrl: 'https://nav.example?token=secret' }));
});
