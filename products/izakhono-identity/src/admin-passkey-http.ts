import { D1PasskeyStores } from "./d1-passkey-stores";
import { D1FortressPasskeyPolicy } from "./fortress-passkey-policy";
import { IzakhonoAdminPasskeys } from "./admin-passkeys";
import { resolveAdminSession, revokeAdminSession } from "./admin-session";
import { SimpleWebAuthnVerifier, createAdminAuthenticationOptions, createAdminRegistrationOptions } from "./simplewebauthn-verifier";

interface RouteEnv {
  DB: ConstructorParameters<typeof D1PasskeyStores>[0];
  ADMIN_SECRET?: string;
  ADMIN_ORIGIN?: string;
  ADMIN_RP_ID?: string;
  IZAKHONO_OWNER_SUBJECT_ID?: string;
}

type OwnerCheck = (request: Request, env: RouteEnv) => Promise<boolean>;

function response(data: unknown, status = 200, headers?: HeadersInit): Response {
  const result = new Headers(headers);
  result.set("content-type", "application/json; charset=utf-8");
  result.set("cache-control", "no-store");
  result.set("x-content-type-options", "nosniff");
  result.set("referrer-policy", "same-origin");
  return new Response(JSON.stringify(data), { status, headers: result });
}

function originAllowed(request: Request, env: RouteEnv): boolean {
  if (!env.ADMIN_ORIGIN || !env.ADMIN_RP_ID) return false;
  try {
    const expected = new URL(env.ADMIN_ORIGIN);
    return expected.protocol === "https:"
      && expected.origin === env.ADMIN_ORIGIN
      && expected.hostname === env.ADMIN_RP_ID
        ? request.headers.get("origin") === expected.origin
        : expected.protocol === "https:"
          && expected.origin === env.ADMIN_ORIGIN
          && (expected.hostname === env.ADMIN_RP_ID || expected.hostname.endsWith("." + env.ADMIN_RP_ID))
          && request.headers.get("origin") === expected.origin;
  } catch {
    return false;
  }
}

function configured(env: RouteEnv): boolean {
  if (!env.ADMIN_ORIGIN || !env.ADMIN_RP_ID) return false;
  try {
    const origin = new URL(env.ADMIN_ORIGIN);
    return origin.protocol === "https:"
      && origin.origin === env.ADMIN_ORIGIN
      && (origin.hostname === env.ADMIN_RP_ID || origin.hostname.endsWith("." + env.ADMIN_RP_ID));
  } catch {
    return false;
  }
}

function ownerSubject(env: RouteEnv): string {
  return (env.IZAKHONO_OWNER_SUBJECT_ID || "owner_primary").trim();
}

function service(env: RouteEnv) {
  if (!configured(env)) throw new Error("Administrator passkey origin and RP ID are not configured for this exact production domain");
  const stores = new D1PasskeyStores(env.DB);
  const fortress = new D1FortressPasskeyPolicy(env.DB);
  const passkeys = new IzakhonoAdminPasskeys({
    origin: env.ADMIN_ORIGIN!,
    rpId: env.ADMIN_RP_ID!,
    sessionTtlSeconds: 3600,
    challengeTtlSeconds: 300,
  }, stores, stores, stores, stores, new SimpleWebAuthnVerifier(), fortress);
  return { stores, fortress, passkeys };
}

async function readBody(request: Request): Promise<any | null> {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) return null;
  try { return await request.json(); } catch { return null; }
}

function isLegacyOwnerSecret(request: Request, env: RouteEnv): boolean {
  const supplied = request.headers.get("x-admin-secret") || "";
  return Boolean(env.ADMIN_SECRET && supplied && supplied === env.ADMIN_SECRET);
}

/** HTTP adapter for the IZAKHONO identity authority. Unconfigured origins fail closed. */
export async function adminPasskeyHttpRoute(
  request: Request,
  env: RouteEnv,
  ownerCheck: OwnerCheck,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const isPasskeyPath = path.startsWith("/api/admin/passkeys")
    || path === "/api/admin/session"
    || path === "/api/admin/session/logout";
  if (!isPasskeyPath) return null;

  if (path === "/api/admin/session" && request.method === "GET") {
    if (!configured(env)) return response({ ok: false, error: "Administrator passkey authentication is not configured on this domain" }, 503);
    try {
      const { stores, fortress } = service(env);
      const principal = await resolveAdminSession({
        cookieHeader: request.headers.get("cookie"),
        store: stores,
        idleTtlSeconds: 1800,
      });
      if (!principal || !principal.roles.includes("owner")) return response({ ok: true, authenticated: false });
      if (!(await fortress.allow({ subjectId: principal.subjectId, action: "admin:access" }))) {
        return response({ ok: true, authenticated: false });
      }
      return response({ ok: true, authenticated: true, subjectId: principal.subjectId, roles: principal.roles });
    } catch {
      return response({ ok: false, error: "Administrator session could not be verified" }, 503);
    }
  }

  if (path === "/api/admin/passkeys/authentication/options" && request.method === "POST") {
    if (!configured(env)) return response({ ok: false, error: "Passkey sign-in is not configured for this domain" }, 503);
    if (!originAllowed(request, env)) return response({ ok: false, error: "Origin rejected" }, 403);
    try {
      const { passkeys } = service(env);
      const challenge = await passkeys.beginAuthentication();
      const options = await createAdminAuthenticationOptions({ challenge: challenge.challenge, rpId: env.ADMIN_RP_ID! });
      return response({ ok: true, challengeId: challenge.challengeId, options });
    } catch {
      return response({ ok: false, error: "Could not start administrator passkey authentication" }, 503);
    }
  }

  if (path === "/api/admin/passkeys/authentication/verify" && request.method === "POST") {
    if (!configured(env)) return response({ ok: false, error: "Passkey sign-in is not configured for this domain" }, 503);
    if (!originAllowed(request, env)) return response({ ok: false, error: "Origin rejected" }, 403);
    const body = await readBody(request);
    if (!body?.challengeId || !body?.response || typeof body.response.id !== "string") {
      return response({ ok: false, error: "challengeId and WebAuthn response are required" }, 400);
    }
    try {
      const { passkeys } = service(env);
      const result = await passkeys.finishAuthentication({
        challengeId: String(body.challengeId),
        credentialId: body.response.id,
        response: body.response,
      });
      return response({ ok: true, authenticated: true, expiresAt: result.expiresAt }, 200, { "set-cookie": result.cookie });
    } catch {
      return response({ ok: false, error: "Passkey authentication failed" }, 401);
    }
  }

  if (path === "/api/admin/session/logout" && request.method === "POST") {
    if (!configured(env)) return response({ ok: false, error: "Administrator session service is not configured" }, 503);
    if (!originAllowed(request, env)) return response({ ok: false, error: "Origin rejected" }, 403);
    try {
      const { stores } = service(env);
      const cookie = await revokeAdminSession({ cookieHeader: request.headers.get("cookie"), store: stores });
      return response({ ok: true, loggedOut: true }, 200, { "set-cookie": cookie });
    } catch {
      return response({ ok: false, error: "Could not revoke administrator session" }, 503);
    }
  }

  if (path === "/api/admin/passkeys/enrollment/options" && request.method === "POST") {
    if (!configured(env)) return response({ ok: false, error: "Passkey enrollment is not configured for this domain" }, 503);
    if (!originAllowed(request, env)) return response({ ok: false, error: "Origin rejected" }, 403);
    if (!isLegacyOwnerSecret(request, env) || !(await ownerCheck(request, env))) {
      return response({ ok: false, error: "A verified existing owner credential is required to enroll the first trusted passkey" }, 401);
    }
    try {
      const { stores, passkeys } = service(env);
      const subjectId = ownerSubject(env);
      if (!subjectId) return response({ ok: false, error: "Owner subject is not configured" }, 503);
      await env.DB.prepare(
        "INSERT OR IGNORE INTO izakhono_admin_principals(subject_id,status,roles_json,created_at,updated_at) VALUES(?,'active','[\\"owner\\"]',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
      ).bind(subjectId).run();
      const existing = await stores.listForSubject(subjectId);
      const challenge = await passkeys.beginEnrollment(subjectId);
      const options = await createAdminRegistrationOptions({
        challenge: challenge.challenge,
        rpName: "IZAKHONO AI",
        rpId: env.ADMIN_RP_ID!,
        subjectId,
        userName: "IZAKHONO Owner",
        existingCredentials: existing.filter(item => !item.revokedAt).map(item => ({
          credentialId: item.credentialId,
          transports: item.transports,
        })),
      });
      return response({ ok: true, challengeId: challenge.challengeId, options });
    } catch {
      return response({ ok: false, error: "Could not start trusted-device enrollment" }, 503);
    }
  }

  if (path === "/api/admin/passkeys/enrollment/verify" && request.method === "POST") {
    if (!configured(env)) return response({ ok: false, error: "Passkey enrollment is not configured for this domain" }, 503);
    if (!originAllowed(request, env)) return response({ ok: false, error: "Origin rejected" }, 403);
    if (!isLegacyOwnerSecret(request, env) || !(await ownerCheck(request, env))) {
      return response({ ok: false, error: "A verified existing owner credential is required to complete enrollment" }, 401);
    }
    const body = await readBody(request);
    if (!body?.challengeId || !body?.response) return response({ ok: false, error: "challengeId and WebAuthn response are required" }, 400);
    try {
      const { passkeys } = service(env);
      const result = await passkeys.finishEnrollment({
        subjectId: ownerSubject(env),
        challengeId: String(body.challengeId),
        response: body.response,
      });
      return response({ ok: true, credentialId: result.credentialId });
    } catch {
      return response({ ok: false, error: "Passkey enrollment verification failed" }, 401);
    }
  }

  if (path === "/api/admin/passkeys" && request.method === "GET") {
    if (!(await ownerCheck(request, env))) return response({ ok: false, error: "Unauthorized" }, 401);
    try {
      const { stores } = service(env);
      const credentials = await stores.listForSubject(ownerSubject(env));
      return response({
        ok: true,
        credentials: credentials.map(item => ({
          id: item.id,
          createdAt: item.createdAt,
          revokedAt: item.revokedAt || null,
          transports: item.transports || [],
        })),
      });
    } catch {
      return response({ ok: false, error: "Passkey inventory is unavailable" }, 503);
    }
  }

  const revoke = path.match(/^\/api\/admin\/passkeys\/([^/]+)\/revoke$/);
  if (revoke && request.method === "POST") {
    if (!configured(env)) return response({ ok: false, error: "Passkey management is not configured" }, 503);
    if (!originAllowed(request, env)) return response({ ok: false, error: "Origin rejected" }, 403);
    if (!isLegacyOwnerSecret(request, env) || !(await ownerCheck(request, env))) {
      return response({ ok: false, error: "Fresh owner verification is required for credential revocation" }, 401);
    }
    try {
      const { passkeys } = service(env);
      await passkeys.revokeCredential(ownerSubject(env), decodeURIComponent(revoke[1]));
      return response({ ok: true, revoked: true });
    } catch {
      return response({ ok: false, error: "Credential revocation failed" }, 409);
    }
  }

  return response({ ok: false, error: "Method not allowed" }, 405, { allow: "GET, POST" });
}
