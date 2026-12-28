import { FORTRESS_LAYERS, type AdvanceInput, type FortressLayer } from './onion-cycle.js';
import type { FortressPrincipal } from './access-control.js';
import { FortressAuthorizedCycleService } from './cycle-access-service.js';

export interface FortressSessionResolver {
  resolve(request: Request): Promise<FortressPrincipal | null>;
}

const MAX_BODY_BYTES = 32 * 1024;
class RequestTooLargeError extends Error {}
async function readLimitedBody(request: Request): Promise<string> {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_BODY_BYTES) throw new RequestTooLargeError();
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new RequestTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(merged);
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'",
  },
});

/** Framework-neutral HTTP boundary; host router mounts this under /api/fortress/cycle. */
export function createFortressCycleHandler(
  cycles: FortressAuthorizedCycleService,
  sessions: FortressSessionResolver,
): (request: Request) => Promise<Response> {
  return async request => {
    try {
      const principal = await sessions.resolve(request);
      if (!principal) return json({ error: 'Authentication required' }, 401);
      const url = new URL(request.url);
      if (url.pathname !== '/api/fortress/cycle') return json({ error: 'Not found' }, 404);

      if (request.method === 'GET') {
        const state = await cycles.status(principal);
        return json({ state });
      }
      if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
      const origin = request.headers.get('origin');
      if (origin && new URL(origin).origin !== url.origin) return json({ error: 'Cross-origin request denied' }, 403);
      if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
        return json({ error: 'application/json content type required' }, 415);
      }

      let body: Record<string, unknown>;
      try {
        const raw = await readLimitedBody(request);
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'JSON object required' }, 400);
        body = parsed as Record<string, unknown>;
      } catch (error) {
        if (error instanceof RequestTooLargeError) return json({ error: 'Request body too large' }, 413);
        return json({ error: 'Invalid JSON or UTF-8 request body' }, 400);
      }

      const action = body.action;
      if (action === 'start') {
        if (Object.keys(body).some(key => !['action', 'occurredAt'].includes(key)) ||
            (body.occurredAt !== undefined && typeof body.occurredAt !== 'string')) return json({ error: 'Invalid start payload' }, 400);
        const result = typeof body.occurredAt === 'string' ? await cycles.start(principal, body.occurredAt) : await cycles.start(principal);
        return json({ result }, 201);
      }
      if (action === 'advance') {
        if (Object.keys(body).some(key => !['action', 'input'].includes(key))) return json({ error: 'Unexpected advance payload field' }, 400);
        const input = body.input;
        if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: 'input object required' }, 400);
        const candidate = input as Record<string, unknown>;
        if (typeof candidate.reference !== 'string' || !candidate.reference.trim() || candidate.reference.length > 500 ||
            typeof candidate.occurredAt !== 'string' || candidate.occurredAt.length > 64 ||
            !['PASS', 'FAIL', 'OBSERVED'].includes(String(candidate.result)) ||
            (candidate.approvalReference !== undefined && typeof candidate.approvalReference !== 'string') ||
            (candidate.dependenciesVerified !== undefined && typeof candidate.dependenciesVerified !== 'boolean') ||
            (candidate.notes !== undefined && (typeof candidate.notes !== 'string' || candidate.notes.length > 2000))) {
          return json({ error: 'Invalid phase evidence payload' }, 400);
        }
        const allowed = new Set(['reference', 'occurredAt', 'result', 'approvalReference', 'dependenciesVerified', 'notes']);
        if (Object.keys(candidate).some(key => !allowed.has(key))) return json({ error: 'Unexpected phase evidence field' }, 400);
        const advance: Omit<AdvanceInput, 'actor'> = {
          reference: candidate.reference,
          occurredAt: candidate.occurredAt,
          result: candidate.result as AdvanceInput['result'],
          ...(typeof candidate.approvalReference === 'string' ? { approvalReference: candidate.approvalReference } : {}),
          ...(typeof candidate.dependenciesVerified === 'boolean' ? { dependenciesVerified: candidate.dependenciesVerified } : {}),
          ...(typeof candidate.notes === 'string' ? { notes: candidate.notes } : {}),
        };
        const result = await cycles.advance(principal, advance);
        return json({ result });
      }
      if (action === 'reopen') {
        if (Object.keys(body).some(key => !['action', 'layer', 'reason', 'occurredAt'].includes(key)) ||
            typeof body.layer !== 'string' || !FORTRESS_LAYERS.includes(body.layer as FortressLayer) ||
            typeof body.reason !== 'string' || body.reason.trim().length < 8 || body.reason.length > 1000 ||
            (body.occurredAt !== undefined && typeof body.occurredAt !== 'string')) return json({ error: 'Valid layer, reason and timestamp required' }, 400);
        const result = typeof body.occurredAt === 'string'
          ? await cycles.reopen(principal, body.layer as FortressLayer, body.reason, body.occurredAt)
          : await cycles.reopen(principal, body.layer as FortressLayer, body.reason);
        return json({ result });
      }
      return json({ error: 'Unknown action' }, 400);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed';
      if (message.includes('access denied')) return json({ error: message }, 403);
      if (message.includes('journal integrity failure')) return json({ error: 'Security journal integrity check failed' }, 503);
      return json({ error: message }, 400);
    }
  };
}
