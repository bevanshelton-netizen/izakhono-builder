export const MAX_FORTRESS_RESPONSE_BYTES = 16 * 1024;
const MAX_TOKEN_LENGTH = 8192;
const MAX_SESSION_LIFETIME_SECONDS = 15 * 60;

/**
 * Ask FORTRESS to verify a bearer session against its signing key and live
 * session registry. A null result is an intentional fail-closed response.
 *
 * This verifies identity only. CLOUD must separately resolve tenant/project
 * memberships and CLOUD roles from its own PostgreSQL authority.
 */
export async function introspectFortressSession({
  token,
  endpoint,
  issuer,
  audience,
  expectedTenantId,
  fetchImpl = fetch,
  nowMs = () => Date.now(),
  timeoutMs = 3000
}) {
  if (
    typeof token !== 'string' || token.length < 16 || token.length > MAX_TOKEN_LENGTH ||
    typeof issuer !== 'string' || !issuer.trim() ||
    typeof audience !== 'string' || !audience.trim() ||
    !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10000
  ) return null;

  let url;
  try {
    url = new URL(endpoint);
    if (
      url.protocol !== 'https:' ||
      url.username || url.password ||
      url.search || url.hash ||
      url.pathname !== '/api/fortress/session'
    ) return null;
  } catch {
    return null;
  }

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) return null;
    const mediaType = (response.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    if (mediaType !== 'application/json') return null;

    const declaredLength = response.headers.get('content-length');
    if (declaredLength !== null) {
      const length = Number(declaredLength);
      if (!Number.isSafeInteger(length) || length < 0 || length > MAX_FORTRESS_RESPONSE_BYTES) return null;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > MAX_FORTRESS_RESPONSE_BYTES) return null;

    const result = JSON.parse(new TextDecoder().decode(bytes));
    const principal = result?.principal;
    const expiresAt = result?.expiresAt;
    const currentSeconds = Math.floor(nowMs() / 1000);
    if (
      result?.valid !== true ||
      !principal ||
      typeof principal.id !== 'string' || !principal.id.trim() ||
      typeof principal.tenantId !== 'string' || !principal.tenantId.trim() ||
      !Number.isSafeInteger(expiresAt) ||
      expiresAt <= currentSeconds ||
      expiresAt > currentSeconds + MAX_SESSION_LIFETIME_SECONDS ||
      (expectedTenantId !== undefined && principal.tenantId !== expectedTenantId)
    ) return null;

    return Object.freeze({
      subjectId: principal.id,
      tenantId: principal.tenantId,
      issuer,
      audience,
      verifiedAt: new Date(nowMs()).toISOString(),
      expiresAt
    });
  } catch {
    return null;
  }
}
