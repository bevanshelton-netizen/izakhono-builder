import { NextResponse } from 'next/server';
import { checkInternalWorkerAuthorization } from './internal-worker-auth-core.mjs';

/**
 * Protects privileged background execution endpoints from public invocation.
 * Configure IZAKHONO_INTERNAL_WORKER_TOKEN in the server-side secret store.
 */
export function requireInternalWorker(request: Request) {
  const decision = checkInternalWorkerAuthorization(
    process.env.IZAKHONO_INTERNAL_WORKER_TOKEN || '',
    request.headers.get('authorization') || '',
  );
  if (!decision) return null;
  return NextResponse.json(
    { ok: false, error: decision.error },
    { status: decision.status, headers: { 'cache-control': 'no-store' } },
  );
}
