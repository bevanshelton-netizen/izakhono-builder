import crypto from 'node:crypto';

export class FortressAuthorizationError extends Error {
  constructor(code, message, statusCode = null) {
    super(message);
    this.name = 'FortressAuthorizationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function canonicalDecision(value) {
  const fields = Object.fromEntries(
    Object.entries(value).filter(([key]) => key !== 'decision_signature').sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  );
  return JSON.stringify(fields);
}

function safeEqualHex(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createFortressAuthorizationClient({
  baseUrl = process.env.FORTRESS_AUTHZ_URL,
  apiKey = process.env.FORTRESS_HOST_API_KEY,
  fetchImpl = globalThis.fetch,
  timeoutMs = 2500,
  now = () => Date.now(),
} = {}) {
  if (!baseUrl || !apiKey || typeof fetchImpl !== 'function') {
    throw new FortressAuthorizationError('CONFIG_REQUIRED', 'FORTRESS authorization URL, workload key and fetch implementation are required');
  }
  let endpoint;
  try {
    endpoint = new URL('/api/v1/partner/host/authorization/decide', baseUrl);
  } catch {
    throw new FortressAuthorizationError('CONFIG_INVALID', 'FORTRESS authorization URL is invalid');
  }
  if (endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)) {
    throw new FortressAuthorizationError('TLS_REQUIRED', 'FORTRESS authorization requires HTTPS');
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new FortressAuthorizationError('CONFIG_INVALID', 'FORTRESS authorization URL must not contain credentials, query or fragment');
  }

  return {
    async authorize({ tenantRef, expectedHostTenantId, action, resourceType, resourceId }) {
      for (const [name, value] of Object.entries({ tenantRef, expectedHostTenantId, action, resourceType, resourceId })) {
        if (typeof value !== 'string' || !value.trim()) {
          throw new FortressAuthorizationError('REQUEST_INVALID', `Missing or invalid ${name}`);
        }
      }
      const requestId = crypto.randomUUID();
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-fortress-api-key': apiKey,
          },
          body: JSON.stringify({
            contract_version: '1',
            request_id: requestId,
            external_tenant_ref: tenantRef,
            action,
            resource_type: resourceType,
            resource_id: resourceId,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throw new FortressAuthorizationError('AUTHZ_UNAVAILABLE', 'FORTRESS authorization service unavailable');
      }
      if (!response.ok) {
        throw new FortressAuthorizationError('AUTHZ_HTTP_ERROR', 'FORTRESS rejected the authorization request', response.status);
      }
      let decision;
      try {
        const raw = await response.text();
        if (raw.length > 16384) throw new Error('response too large');
        decision = JSON.parse(raw);
      } catch {
        throw new FortressAuthorizationError('RESPONSE_INVALID', 'FORTRESS authorization response is invalid');
      }
      const expectedSignature = crypto.createHmac('sha256', apiKey).update(canonicalDecision(decision), 'utf8').digest('hex');
      if (!safeEqualHex(decision.decision_signature, expectedSignature)) {
        throw new FortressAuthorizationError('SIGNATURE_INVALID', 'FORTRESS authorization response signature is invalid');
      }
      if (decision.contract_version !== '1' || decision.policy_version !== 'host-authz-v1') {
        throw new FortressAuthorizationError('CONTRACT_UNSUPPORTED', 'FORTRESS authorization contract or policy version is unsupported');
      }
      if (decision.request_id !== requestId) {
        throw new FortressAuthorizationError('REQUEST_ID_MISMATCH', 'FORTRESS decision does not match this authorization request');
      }
      if (decision.action !== action || decision.resource_type !== resourceType || decision.resource_id !== resourceId) {
        throw new FortressAuthorizationError('DECISION_MISMATCH', 'FORTRESS decision does not match the requested action and resource');
      }
      if (decision.host_tenant_id !== expectedHostTenantId) {
        throw new FortressAuthorizationError('TENANT_MISMATCH', 'FORTRESS decision tenant does not match the HOST tenant');
      }
      const issuedAt = Date.parse(decision.issued_at);
      const expiresAt = Date.parse(decision.expires_at);
      const current = now();
      if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || issuedAt > current + 5000 || expiresAt <= current || expiresAt - issuedAt > 30000) {
        throw new FortressAuthorizationError('DECISION_EXPIRED', 'FORTRESS authorization decision is expired or has an invalid lifetime');
      }
      if (decision.decision !== 'allow') {
        throw new FortressAuthorizationError('FORBIDDEN', `FORTRESS denied the request: ${decision.reason_code || 'policy_denied'}`, 403);
      }
      if (!decision.decision_id || !decision.principal_id || !decision.organisation_id) {
        throw new FortressAuthorizationError('RESPONSE_INVALID', 'FORTRESS authorization response is missing identity or audit references');
      }
      return decision;
    },
  };
}
