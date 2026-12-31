import { timingSafeEqual } from 'node:crypto';

export const MIN_INTERNAL_WORKER_TOKEN_BYTES = 32;

/**
 * Returns null when authorized, otherwise a fail-closed HTTP status and error code.
 * The caller must not expose the configured token or comparison inputs.
 */
export function checkInternalWorkerAuthorization(expectedToken, authorizationHeader) {
  const expected = typeof expectedToken === 'string' ? expectedToken : '';
  if (Buffer.byteLength(expected, 'utf8') < MIN_INTERNAL_WORKER_TOKEN_BYTES) {
    return { status: 503, error: 'internal_worker_auth_not_configured' };
  }

  const authorization = typeof authorizationHeader === 'string' ? authorizationHeader : '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  const expectedBytes = Buffer.from(expected, 'utf8');
  const suppliedBytes = Buffer.from(supplied, 'utf8');
  const valid = suppliedBytes.length === expectedBytes.length &&
    timingSafeEqual(suppliedBytes, expectedBytes);

  return valid ? null : { status: 401, error: 'internal_worker_auth_required' };
}
