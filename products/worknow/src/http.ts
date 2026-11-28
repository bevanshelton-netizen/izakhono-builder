import { readCustomerSessionCookie, type CustomerAuthDB } from "../../../src/customer-auth.js";
import { resolveWorknowActor, resolveWorknowCandidate } from "../../../src/worknow-auth.js";
import { D1WorknowStore, type WorknowD1Database } from "./d1-store.js";
import { WorknowServerAdapter } from "./server-adapter.js";
import { WorknowPolicyError } from "./core.js";

interface WorknowHttpEnv {
  DB: WorknowD1Database & CustomerAuthDB;
  WORKNOW_PRIVACY_NOTICE_VERSION?: string;
  WORKNOW_ENABLED?: string;
}
const ROOT = "/api/worknow/v1";
const json = (data: unknown, status = 200, init?: HeadersInit) => {
  const headers = new Headers(init);
  headers.set("content-type","application/json; charset=utf-8");
  if (!headers.has("cache-control")) headers.set("cache-control","no-store");
  return new Response(JSON.stringify(data), { status, headers });
};
const safeError = (requestId: string, code: string, message: string, status: number) =>
  json({ ok:false, error:{ code, message, requestId } }, status);
const requestId = () => crypto.randomUUID();

function sameOriginMutation(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
function sessionToken(request: Request): string | null {
  return readCustomerSessionCookie(request);
}
async function candidate(request: Request, env: WorknowHttpEnv) {
  const token = sessionToken(request);
  if (!token) return null;
  return resolveWorknowCandidate(env.DB, token);
}
async function consumeRateLimit(env: WorknowHttpEnv, key: string, limit: number, now = new Date()): Promise<boolean> {
  const windowStart = new Date(Math.floor(now.getTime() / 3600000) * 3600000).toISOString();
  const row = await env.DB.prepare("INSERT INTO worknow_rate_limit_buckets(scope_key,window_start,request_count,updated_at) VALUES(?,?,1,?) ON CONFLICT(scope_key) DO UPDATE SET request_count=CASE WHEN worknow_rate_limit_buckets.window_start < excluded.window_start THEN 1 ELSE worknow_rate_limit_buckets.request_count+1 END, window_start=excluded.window_start, updated_at=excluded.updated_at RETURNING request_count").bind(key,windowStart,now.toISOString()).first<{request_count:number}>();
  return Boolean(row && row.request_count <= limit);
}
async function consumeCandidateApplicationLimit(env: WorknowHttpEnv, subjectId: string): Promise<boolean> {
  return consumeRateLimit(env,'candidate-application:' + subjectId,10);
}
async function consumeEmployerAcknowledgementLimit(env: WorknowHttpEnv, subjectId: string): Promise<boolean> {
  return consumeRateLimit(env,'employer-acknowledgement:' + subjectId,30);
}

async function parseJson(request: Request, maximumBytes = 16_384): Promise<any> {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    throw new Error("Expected application/json");
  }
  const declared = Number(request.headers.get("content-length") || "0");
  if (declared > maximumBytes) throw new Error("Request body is too large");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > maximumBytes) throw new Error("Request body is too large");
  return JSON.parse(raw);
}

/** Authenticated candidate and public discovery routes; employer/moderation routes are added separately. */
export async function worknowHttpRoute(request: Request, env: WorknowHttpEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ROOT + "/") && url.pathname !== ROOT + "/vacancies") return null;
  const rid = requestId();
  if (env.WORKNOW_ENABLED !== "true") {
    return safeError(rid,"SERVICE_UNAVAILABLE","WORKNOW is not enabled in this environment.",503);
  }

  try {
    if (url.pathname === ROOT + "/vacancies" && request.method === "GET") {
      const rows = await env.DB.prepare(`SELECT v.id,v.title,v.description,v.country_code,v.published_at,e.public_display_name AS employer_name
        FROM worknow_vacancies v
        JOIN worknow_employers e ON e.tenant_id=v.tenant_id AND e.id=v.employer_id
        WHERE v.country_code='ZA' AND v.status='published' AND e.verification_status='verified'
          AND e.public_display_name IS NOT NULL AND e.public_display_name_approved_at IS NOT NULL
        ORDER BY v.published_at DESC,v.id DESC LIMIT 50`).all<{
          id:string; title:string; description:string; country_code:string; published_at:string|null; employer_name:string;
        }>();
      return json({ ok:true, items:(rows.results || []).map(row => ({
        id:row.id,title:row.title,description:row.description,country:row.country_code,
        publishedAt:row.published_at,employerName:row.employer_name,
      })) }, 200, { "cache-control":"public, max-age=60" });
    }

    const candidateRoute =
      request.method === "POST" && /^\/api\/worknow\/v1\/vacancies\/[^/]+\/applications$/.test(url.pathname) ||
      request.method === "GET" && /^\/api\/worknow\/v1\/me\/applications\/[^/]+$/.test(url.pathname) ||
      request.method === "POST" && /^\/api\/worknow\/v1\/me\/applications\/[^/]+\/withdraw$/.test(url.pathname);
    const employerAckMatch = request.method === "POST" ? url.pathname.match(/^\/api\/worknow\/v1\/employers\/([^/]+)\/applications\/([^/]+)\/acknowledge$/) : null;
    if (!candidateRoute && !employerAckMatch) return null;

    const adapter = new WorknowServerAdapter(new D1WorknowStore(env.DB));
    if (employerAckMatch) {
      if (!sameOriginMutation(request)) return safeError(rid,"CSRF_REJECTED","Request origin could not be verified.",403);
      const token = sessionToken(request);
      if (!token) return safeError(rid,"UNAUTHENTICATED","Sign in to your IZAKHONO customer account.",401);
      const employerId = decodeURIComponent(employerAckMatch[1]);
      const applicationId = decodeURIComponent(employerAckMatch[2]);
      const employer = await env.DB.prepare("SELECT tenant_id FROM worknow_employers WHERE id=? LIMIT 1").bind(employerId).first<{tenant_id:string}>();
      if (!employer) return safeError(rid,"NOT_FOUND","Application or employer was not found.",404);
      const employerActor = await resolveWorknowActor(env.DB,token,employer.tenant_id);
      if (!employerActor || !["owner","admin","recruiter"].includes(employerActor.role)) {
        return safeError(rid,"FORBIDDEN","Employer membership does not permit this action.",403);
      }
      const allowed = await consumeEmployerAcknowledgementLimit(env,employerActor.subjectId);
      if (!allowed) return safeError(rid,"RATE_LIMITED","Employer acknowledgement limit reached. Try again later.",429);
      const saved = await adapter.acknowledgeReceipt({
        actor:{subjectId:employerActor.subjectId,tenantId:employerActor.tenantId},
        requestId:rid,now:() => new Date().toISOString(),
      },applicationId);
      return json({ok:true,application:{id:saved.id,status:saved.status}});
    }

    const actor = await candidate(request, env);
    if (!actor) return safeError(rid,"UNAUTHENTICATED","Sign in to your IZAKHONO customer account.",401);
    if (request.method === "POST" && url.pathname.includes("/vacancies/") && url.pathname.endsWith("/applications")) {
      const allowed = await consumeCandidateApplicationLimit(env, actor.subjectId);
      if (!allowed) return safeError(rid,"RATE_LIMITED","Application submission limit reached. Try again later.",429);
      if (!sameOriginMutation(request)) return safeError(rid,"CSRF_REJECTED","Request origin could not be verified.",403);
      const vacancyId = decodeURIComponent(url.pathname.split("/").at(-2) || "");
      const body = await parseJson(request);
      const keys = Object.keys(body || {}).sort();
      if (keys.join(",") !== "directEmployerConsent,privacyNoticeVersion" ||
          body.directEmployerConsent !== true ||
          typeof body.privacyNoticeVersion !== "string" ||
          body.privacyNoticeVersion !== env.WORKNOW_PRIVACY_NOTICE_VERSION) {
        return safeError(rid,"INVALID_APPLICATION","Current privacy notice acceptance is required.",400);
      }
      const saved = await adapter.applyDirect({
        actor, requestId:rid, now:() => new Date().toISOString(),
      }, {
        vacancyId,
        consent:{ directEmployerApplication:true, privacyNoticeVersion:body.privacyNoticeVersion, consentedAt:new Date().toISOString() },
      });
      const employer = await env.DB.prepare("SELECT public_display_name FROM worknow_employers WHERE tenant_id=? AND id=? AND public_display_name_approved_at IS NOT NULL LIMIT 1")
        .bind(saved.tenantId,saved.employerId).first<{public_display_name:string}>();
      return json({ ok:true, application:{
        id:saved.id,vacancyId:saved.vacancyId,status:saved.status,submittedAt:saved.submittedAt,
        employerName:employer?.public_display_name || "Employer",
      } },201);
    }

    const statusMatch = url.pathname.match(/^\/api\/worknow\/v1\/me\/applications\/([^/]+)$/);
    if (request.method === "GET" && statusMatch) {
      const saved = await adapter.getApplicantApplication({
        actor, requestId:rid, now:() => new Date().toISOString(),
      },decodeURIComponent(statusMatch[1]));
      return json({ ok:true, application:{
        id:saved.id,vacancyId:saved.vacancyId,status:saved.status,submittedAt:saved.submittedAt,
      } });
    }

    const withdrawMatch = url.pathname.match(/^\/api\/worknow\/v1\/me\/applications\/([^/]+)\/withdraw$/);
    if (request.method === "POST" && withdrawMatch) {
      if (!sameOriginMutation(request)) return safeError(rid,"CSRF_REJECTED","Request origin could not be verified.",403);
      const saved = await adapter.withdrawApplicantApplication({
        actor, requestId:rid, now:() => new Date().toISOString(),
      },decodeURIComponent(withdrawMatch[1]));
      return json({ ok:true, application:{ id:saved.id,status:saved.status } });
    }
    return null;
  } catch (error) {
    if (error instanceof WorknowPolicyError) {
      const notFound = /not found/i.test(error.message);
      return safeError(rid,notFound?"NOT_FOUND":"INVALID_REQUEST",notFound?"Application or vacancy was not found.":error.message,notFound?404:400);
    }
    if (error instanceof SyntaxError || (error instanceof Error && /Expected application\/json|too large/.test(error.message))) {
      return safeError(rid,"INVALID_REQUEST","Request body is invalid.",400);
    }
    return safeError(rid,"INTERNAL_ERROR","WORKNOW could not complete the request.",500);
  }
}
