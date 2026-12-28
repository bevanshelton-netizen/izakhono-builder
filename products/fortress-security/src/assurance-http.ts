import type { FortressPrincipal } from "./access-control.js";
import type { FortressAssuranceService, GuardianSignal } from "./assurance-service.js";
import type { LayerUpdate } from "./assurance-cycle.js";

export type FortressRequestAuthenticator = (request: Request) => Promise<FortressPrincipal | null>;
const MAX_BODY_BYTES = 64 * 1024;
const LAYER_STATUSES = new Set(["PENDING","INSPECTING","TESTING","REMEDIATING","RETESTING","VERIFIED","RISK_ACCEPTED","BLOCKED","NEEDS_REVISIT"]);
const EVIDENCE_KINDS = new Set(["inspection","test","remediation","retest","approval","guardian-event"]);
const FINDING_SEVERITIES = new Set(["CRITICAL","HIGH","MEDIUM","LOW","INFO"]);
const FINDING_STATES = new Set(["OPEN","IN_PROGRESS","RESOLVED","RISK_ACCEPTED"]);
function validLayerUpdate(body: Record<string, unknown>): boolean {
  if (typeof body.status !== "string" || !LAYER_STATUSES.has(body.status)) return false;
  if (body.now !== undefined && typeof body.now !== "string") return false;
  if (body.riskAcceptedBy !== undefined && typeof body.riskAcceptedBy !== "string") return false;
  if (body.evidence !== undefined && (!Array.isArray(body.evidence) || body.evidence.some(item =>
    !isObject(item) || typeof item.id !== "string" || typeof item.kind !== "string" ||
    !EVIDENCE_KINDS.has(item.kind) || typeof item.digest !== "string" ||
    typeof item.recordedAt !== "string" || typeof item.summary !== "string"))) return false;
  if (body.findings !== undefined && (!Array.isArray(body.findings) || body.findings.some(item =>
    !isObject(item) || typeof item.id !== "string" || typeof item.severity !== "string" ||
    !FINDING_SEVERITIES.has(item.severity) || typeof item.state !== "string" ||
    !FINDING_STATES.has(item.state)))) return false;
  return true;
}
const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers });
}
function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return null;
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) throw new Error("FORTRESS request body exceeds the 64 KiB limit.");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("FORTRESS request body must be valid JSON."); }
  return isObject(value) ? value : null;
}
function statusFor(error: unknown): number {
  const message = error instanceof Error ? error.message : String(error);
  if (/exceeds the 64 KiB/i.test(message)) return 413;
  if (/access denied|unauthorized|unauthenticated|authentication/i.test(message)) return 403;
  if (/already exists|conflict|duplicate/i.test(message)) return 409;
  if (/requires|must|invalid|unknown|rejected|not found|verification|findings|layer/i.test(message)) return 400;
  return 500;
}

/** Framework-neutral authenticated HTTP adapter. The host must supply trusted identity
 * resolution and mount this handler behind its normal network/rate-limit controls. */
export function createFortressAssuranceHttpHandler(
  service: FortressAssuranceService,
  authenticate: FortressRequestAuthenticator,
) {
  if (!service || typeof service.advance !== "function" || typeof authenticate !== "function") {
    throw new TypeError("FORTRESS assurance service and trusted request authenticator are required.");
  }
  return async function handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    const prefix = "/api/fortress/assurance";
    if (url.pathname !== prefix && !url.pathname.startsWith(prefix + "/")) return null;
    try {
      const principal = await authenticate(request);
      if (!principal?.active || !principal.id?.trim() || !principal.tenantId?.trim()) {
        return response({ ok: false, error: "Authentication required." }, 401);
      }
      if (url.pathname === prefix + "/cycles" && request.method === "POST") {
        const body = await readJson(request);
        if (!body || typeof body.cycleId !== "string" || !body.cycleId.trim()) return response({ok:false,error:"cycleId is required."},400);
        const cycle = await service.startCycle(principal, principal.tenantId, body.cycleId, typeof body.now === "string" ? body.now : undefined);
        return response({ok:true,cycle},201);
      }
      if (url.pathname === prefix + "/cycles") return response({ok:false,error:"Method not allowed."},405);
      const match = url.pathname.match(/^\/api\/fortress\/assurance\/cycles\/([^/]+)(?:\/(layers\/([0-9]+)|advance|reopen|guardian-signals))?$/);
      if (!match) return response({ok:false,error:"FORTRESS assurance route not found."},404);
      const cycleId = decodeURIComponent(match[1]);
      const operation = match[2] ?? "";
      if (!operation && request.method === "GET") {
        const cycle = await service.readCycle(principal, principal.tenantId, cycleId);
        return cycle ? response({ok:true,cycle}) : response({ok:false,error:"Cycle not found."},404);
      }
      if (!operation) return response({ok:false,error:"Method not allowed."},405);
      const body = await readJson(request);
      if (!body) return response({ok:false,error:"Expected a JSON object body."},400);
      if (operation.startsWith("layers/") && request.method === "POST") {
        if (!validLayerUpdate(body)) return response({ok:false,error:"Layer update schema is invalid."},400);
        const cycle = await service.readCycle(principal,principal.tenantId,cycleId);
        if (!cycle) return response({ok:false,error:"Cycle not found."},404);
        const update = body as unknown as LayerUpdate;
        const next = await service.setLayer(principal,cycle,Number(match[3]),update);
        return response({ok:true,cycle:next});
      }
      if (operation === "advance" && request.method === "POST") {
        const cycle = await service.readCycle(principal,principal.tenantId,cycleId);
        if (!cycle) return response({ok:false,error:"Cycle not found."},404);
        const result = await service.advance(principal,cycle,typeof body.now==="string"?body.now:undefined);
        return response({ok:true,...result});
      }
      if (operation === "reopen" && request.method === "POST") {
        const cycle = await service.readCycle(principal,principal.tenantId,cycleId);
        if (!cycle) return response({ok:false,error:"Cycle not found."},404);
        if (!Array.isArray(body.layerIds) || body.layerIds.some(id=>typeof id!=="number") || typeof body.reason!=="string") {
          return response({ok:false,error:"layerIds and reason are required."},400);
        }
        const next = await service.reopen(principal,cycle,body.layerIds as number[],body.reason,typeof body.now==="string"?body.now:undefined);
        return response({ok:true,cycle:next});
      }
      if (operation === "guardian-signals" && request.method === "POST") {
        const signal = body as unknown as GuardianSignal;
        if (typeof signal.id!=="string" || typeof signal.signature!=="string" || typeof signal.summary!=="string" || typeof signal.digest!=="string" || !Array.isArray(signal.affectedLayerIds) || signal.affectedLayerIds.some(id=>typeof id!=="number")) {
          return response({ok:false,error:"Signed GUARDIAN signal is incomplete."},400);
        }
        const next = await service.handleGuardianSignal(principal,principal.tenantId,cycleId,signal);
        return response({ok:true,cycle:next});
      }
      return response({ok:false,error:"Method not allowed."},405);
    } catch(error) {
      const message=error instanceof Error?error.message:"FORTRESS request failed.";
      const status=statusFor(error);
      return response({ok:false,error:status===500?"FORTRESS operation failed.":message},status);
    }
  };
}
