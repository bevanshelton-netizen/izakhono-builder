import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

const MIN_TOKEN_BYTES = 32;

/**
 * Protects background execution endpoints from public invocation.
 * Configure IZAKHONO_INTERNAL_WORKER_TOKEN in the server-side secret store.
 */
export function requireInternalWorker(request: Request) {
  const expected = process.env.IZAKHONO_INTERNAL_WORKER_TOKEN || '';
  if (Buffer.byteLength(expected, 'utf8') < MIN_TOKEN_BYTES) {
    return NextResponse.json(
      { ok: false, error: 'internal_worker_auth_not_configured' },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
  }

  const authorization = request.headers.get('authorization') || '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  const expectedBytes = Buffer.from(expected, 'utf8');
  const suppliedBytes = Buffer.from(supplied, 'utf8');
  const valid = suppliedBytes.length === expectedBytes.length &&
    timingSafeEqual(suppliedBytes, expectedBytes);

  if (!valid) {
    return NextResponse.json(
      { ok: false, error: 'internal_worker_auth_required' },
      { status: 401, headers: { 'cache-control': 'no-store' } },
    );
  }
  return null;
}
