import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createFortressAuthorizationClient, FortressAuthorizationError } from './fortress-authz.mjs';

const apiKey = 'ft_live_test_workload_key';

function signedDecision(overrides = {}) {
  const value = {
    contract_version: '1',
    request_id: 'request-placeholder-123',
    decision_id: 'decision-123',
    decision: 'allow',
    reason_code: 'explicit_grant',
    principal_id: 'partner:client-123',
    organisation_id: 'fortress-org-1',
    host_tenant_id: 'host-tenant-1',
    action: 'site:read',
    resource_type: 'site',
    resource_id: 'site-123',
    policy_version: 'host-authz-v1',
    issued_at: new Date(1_800_000_000_000).toISOString(),
    expires_at: new Date(1_800_000_015_000).toISOString(),
    ...overrides,
  };
  const canonical = JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
  value.decision_signature = crypto.createHmac('sha256', apiKey).update(canonical).digest('hex');
  return value;
}

function clientFor(decision, options = {}) {
  const { corruptSignature = false, responseRequestId = null, ...clientOptions } = options;
  return createFortressAuthorizationClient({
    baseUrl: 'https://fortress.example',
    apiKey,
    now: () => 1_800_000_001_000,
    fetchImpl: async (url, init) => {
      assert.equal(String(url), 'https://fortress.example/api/v1/partner/host/authorization/decide');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers['x-fortress-api-key'], apiKey);
      const requestBody = JSON.parse(init.body);
      assert.equal(requestBody.contract_version, '1');
      assert.ok(requestBody.request_id);
      const { decision_signature, ...fields } = decision;
      const responseDecision = signedDecision({ ...fields, request_id: responseRequestId || requestBody.request_id });
      if (corruptSignature) responseDecision.decision_signature = '0'.repeat(64);
      return new Response(JSON.stringify(responseDecision), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    ...clientOptions,
  });
}

const request = {
  tenantRef: 'customer-ref-1',
  expectedHostTenantId: 'host-tenant-1',
  action: 'site:read',
  resourceType: 'site',
  resourceId: 'site-123',
};

test('accepts a signed, fresh, exact tenant/action/resource allow decision', async () => {
  const result = await clientFor(signedDecision()).authorize(request);
  assert.equal(result.decision, 'allow');
  assert.equal(result.decision_id, 'decision-123');
});

test('fails closed on invalid response signature', async () => {
  await assert.rejects(
    clientFor(signedDecision(), { corruptSignature: true }).authorize(request),
    { code: 'SIGNATURE_INVALID' },
  );
});

test('fails closed when the signed tenant mapping differs from the expected tenant', async () => {
  await assert.rejects(
    clientFor(signedDecision()).authorize({ ...request, expectedHostTenantId: 'other-tenant' }),
    { code: 'TENANT_MISMATCH' },
  );
});

test('fails closed on mismatched resource/action', async () => {
  await assert.rejects(
    clientFor(signedDecision({ resource_id: 'other-site' })).authorize(request),
    { code: 'DECISION_MISMATCH' },
  );
});

test('fails closed on expired decision', async () => {
  await assert.rejects(
    clientFor(signedDecision({ expires_at: new Date(1_800_000_000_500).toISOString() })).authorize(request),
    { code: 'DECISION_EXPIRED' },
  );
});

test('fails closed on signed deny decision', async () => {
  await assert.rejects(
    clientFor(signedDecision({ decision: 'deny', reason_code: 'no_matching_grant' })).authorize(request),
    { code: 'FORBIDDEN', statusCode: 403 },
  );
});

test('fails closed on unavailable FORTRESS', async () => {
  const client = createFortressAuthorizationClient({
    baseUrl: 'https://fortress.example',
    apiKey,
    fetchImpl: async () => { throw new Error('network down'); },
  });
  await assert.rejects(client.authorize(request), { code: 'AUTHZ_UNAVAILABLE' });
});

test('requires TLS except loopback development endpoints', () => {
  assert.throws(
    () => createFortressAuthorizationClient({ baseUrl: 'http://fortress.example', apiKey }),
    { code: 'TLS_REQUIRED' },
  );
});

test('requires complete request context', async () => {
  await assert.rejects(clientFor(signedDecision()).authorize({ ...request, expectedHostTenantId: '' }), { code: 'REQUEST_INVALID' });
});

test('uses matching UTF-8 canonicalization for international resource identifiers', async () => {
  const resourceId = 'site-über-01';
  const decision = signedDecision({ resource_id: resourceId });
  const result = await clientFor(decision).authorize({ ...request, resourceId });
  assert.equal(result.resource_id, resourceId);
});

test('fails closed when a validly signed decision is replayed for another request ID', async () => {
  const client = createFortressAuthorizationClient({
    baseUrl: 'https://fortress.example',
    apiKey,
    now: () => 1_800_000_001_000,
    fetchImpl: async () => {
      return new Response(JSON.stringify(signedDecision({ request_id: 'replayed-request-id-123' })), { status: 200 });
    },
  });
  await assert.rejects(client.authorize(request), { code: 'REQUEST_ID_MISMATCH' });
});
