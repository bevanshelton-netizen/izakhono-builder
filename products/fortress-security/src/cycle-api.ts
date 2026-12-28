import { FORTRESS_LAYERS, type AdvanceInput, type FortressLayer } from './onion-cycle.js';
import type { FortressPrincipal } from './access-control.js';
import { FortressAuthorizedCycleService } from './cycle-access-service.js';

export interface FortressSessionResolver {
  resolve(request: Request): Promise<FortressPrincipal | null>;
}

const MAX_BODY_BYTES = 32 * 1024;
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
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

      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: 'Request body too large' }, 413);
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'JSON object required' }, 400);
        body = parsed as Record<string, unknown>;
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }

      const action = body.action;
      if (action === 'start') {
        const result = typeof body.occurredAt === 'string' ? await cycles.start(principal, body.occurredAt) : await cycles.start(principal);
        return json({ result }, 201);
      }
      if (action === 'advance') {
        const input = body.input;
        if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: 'input object required' }, 400);
        const candidate = input as Record<string, unknown>;
        if (typeof candidate.reference !== 'string' || typeof candidate.occurredAt !== 'string' ||
            !['PASS', 'FAIL', 'OBSERVED'].includes(String(candidate.result))) {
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
        if (typeof body.layer !== 'string' || !FORTRESS_LAYERS.includes(body.layer as FortressLayer) ||
            typeof body.reason !== 'string') return json({ error: 'Valid layer and reason required' }, 400);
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
