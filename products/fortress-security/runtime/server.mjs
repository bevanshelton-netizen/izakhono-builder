import http from 'node:http';
import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { Pool } from 'pg';
import { PostgresCycleJournal, PostgresCycleJournalDatabase } from './dist/cycle-journal.js';
import { FortressCycleService } from './dist/cycle-service.js';
import { FortressAuthorizedCycleService } from './dist/cycle-access-service.js';
import { createFortressCycleHandler } from './dist/cycle-api.js';

const PORT = Number(process.env.PORT || 8092);
const MAX_BODY_BYTES = 32 * 1024;
const ISSUER = required('FORTRESS_ISSUER');
const AUDIENCE = required('FORTRESS_AUDIENCE');
const DATABASE_URL = required('FORTRESS_DATABASE_URL');
const jwks = parseJwks(required('FORTRESS_JWKS_JSON'));
const pool = new Pool({ connectionString: DATABASE_URL, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
const journal = new PostgresCycleJournal(new PostgresCycleJournalDatabase(pool));
const cycleService = new FortressCycleService(journal);
const authorizedService = new FortressAuthorizedCycleService(cycleService, {
  async verify() {
    // Production hardening approval is intentionally fail-closed until the
    // authoritative IZAKHONO change-control verifier is connected.
    return false;
  },
});

const sessions = {
  async resolve(request) {
    const authorization = request.headers.get('authorization') || '';
    if (!authorization.startsWith('Bearer ')) return null;
    const token = authorization.slice(7);
    if (token.length > 16_384) return null;
    try {
      const [encodedHeader, encodedClaims, encodedSignature, extra] = token.split('.');
      if (!encodedHeader || !encodedClaims || !encodedSignature || extra !== undefined) return null;
      const header = decodeJson(encodedHeader);
      const claims = decodeJson(encodedClaims);
      if (header.alg !== 'EdDSA' || typeof header.kid !== 'string') return null;
      const pem = jwks[header.kid];
      if (!pem) return null;
      const signature = Buffer.from(encodedSignature, 'base64url');
      const signed = Buffer.from(encodedHeader + '.' + encodedClaims, 'utf8');
      const key = createPublicKey(pem);
      if (key.asymmetricKeyType !== 'ed25519' || !verifySignature(null, signed, key, signature)) return null;
      const now = Math.floor(Date.now() / 1000);
      if (claims.iss !== ISSUER || !audienceMatches(claims.aud, AUDIENCE)) return null;
      if (!Number.isInteger(claims.exp) || claims.exp <= now || claims.exp > now + 900) return null;
      if (!Number.isInteger(claims.iat) || claims.iat > now + 30 || claims.iat < now - 900) return null;
      if (claims.nbf !== undefined && (!Number.isInteger(claims.nbf) || claims.nbf > now + 30)) return null;
      if (claims.active !== true || typeof claims.sub !== 'string' || !claims.sub.trim() ||
          typeof claims.tenant_id !== 'string' || !claims.tenant_id.trim() ||
          !['OWNER', 'SECURITY_ADMIN', 'ANALYST', 'VIEWER'].includes(claims.role)) return null;
      if (claims.sub.length > 200 || claims.tenant_id.length > 200) return null;
      return { id: claims.sub, tenantId: claims.tenant_id, role: claims.role, active: true };
    } catch {
      return null;
    }
  },
};

const handler = createFortressCycleHandler(authorizedService, sessions);

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error(name + '_REQUIRED');
  return value;
}
function parseJwks(raw) {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.keys(parsed).length) {
    throw new Error('FORTRESS_JWKS_JSON_INVALID');
  }
  const out = {};
  for (const [kid, pem] of Object.entries(parsed)) {
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(kid) || typeof pem !== 'string' || !pem.includes('BEGIN PUBLIC KEY')) {
      throw new Error('FORTRESS_JWKS_JSON_INVALID');
    }
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') throw new Error('FORTRESS_SIGNING_KEY_MUST_BE_ED25519');
    out[kid] = pem;
  }
  return Object.freeze(out);
}
function decodeJson(value) {
  const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('INVALID_TOKEN');
  return parsed;
}
function audienceMatches(value, expected) {
  return value === expected || (Array.isArray(value) && value.includes(expected));
}
async function readBody(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

const server = http.createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url || '/', 'http://' + (incoming.headers.host || 'localhost'));
  if (incoming.method === 'GET' && url.pathname === '/health') {
    try {
      const result = await pool.query("SELECT 1 AS ok, to_regclass('public.fortress_cycle_journal') AS journal");
      if (result.rows[0]?.journal !== 'fortress_cycle_journal') return send(outgoing, 503, { ok: false, service: 'FORTRESS', state: 'MIGRATION_REQUIRED' });
      return send(outgoing, 200, { ok: true, service: 'IZAKHONO FORTRESS', mode: 'owned-postgresql', cycleJournal: 'available' });
    } catch {
      return send(outgoing, 503, { ok: false, service: 'FORTRESS', state: 'DATABASE_UNAVAILABLE' });
    }
  }
  if (url.pathname !== '/api/fortress/cycle') return send(outgoing, 404, { error: 'Not found' });
  try {
    const body = incoming.method === 'POST' ? await readBody(incoming) : undefined;
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    const request = new Request('http://fortress.internal' + url.pathname + url.search, {
      method: incoming.method,
      headers,
      ...(body ? { body, duplex: 'half' } : {}),
    });
    const response = await handler(request);
    const responseBody = Buffer.from(await response.arrayBuffer());
    outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    outgoing.end(responseBody);
  } catch (error) {
    send(outgoing, error?.statusCode || 400, { error: error?.statusCode === 413 ? 'Request body too large' : 'Request could not be processed' });
  }
});

server.listen(PORT, '0.0.0.0', () => process.stdout.write('FORTRESS runtime listening on ' + PORT + '\n'));
async function shutdown() {
  server.close();
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
