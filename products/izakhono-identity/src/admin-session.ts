import type { AdminPrincipal } from "./admin-passkeys";

export interface AdminSessionLookup {
  /** Atomically refresh last_seen_at only if session is valid and not idle-expired. */
  resolveByTokenHash(tokenHash: string, now: string, idleCutoff: string): Promise<AdminPrincipal | null>;
  revokeByTokenHash(tokenHash: string, at: string): Promise<void>;
}

const encoder = new TextEncoder();
async function digest(token: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

export function clearAdminSessionCookie(cookieName = "__Host-izakhono_admin"): string {
  if (!/^__Host-[A-Za-z0-9_-]+$/.test(cookieName)) throw new Error("Invalid secure admin cookie name");
  return `${cookieName}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}

/** Resolve only an HttpOnly session cookie value; never trusts client-side identity claims. */
export async function resolveAdminSession(input: {
  cookieHeader: string | null;
  store: AdminSessionLookup;
  now?: Date;
  idleTtlSeconds?: number;
  cookieName?: string;
}): Promise<AdminPrincipal | null> {
  const cookieName = input.cookieName ?? "__Host-izakhono_admin";
  if (!/^__Host-[A-Za-z0-9_-]+$/.test(cookieName) || !input.cookieHeader) return null;
  const values = input.cookieHeader.split(";").map(part => part.trim()).filter(part => part.startsWith(cookieName + "="));
  if (values.length !== 1) return null;
  const token = values[0].slice(cookieName.length + 1);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const idleTtl = input.idleTtlSeconds ?? 1800;
  if (!Number.isInteger(idleTtl) || idleTtl < 60 || idleTtl > 43200) throw new Error("Idle session lifetime must be between 1 minute and 12 hours");
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const idleCutoff = new Date(now.getTime() - idleTtl * 1000).toISOString();
  return input.store.resolveByTokenHash(await digest(token), nowIso, idleCutoff);
}

export async function revokeAdminSession(input: {
  cookieHeader: string | null;
  store: AdminSessionLookup;
  now?: Date;
  cookieName?: string;
}): Promise<string> {
  const cookieName = input.cookieName ?? "__Host-izakhono_admin";
  if (!/^__Host-[A-Za-z0-9_-]+$/.test(cookieName)) throw new Error("Invalid secure admin cookie name");
  if (input.cookieHeader) {
    const values = input.cookieHeader.split(";").map(part => part.trim()).filter(part => part.startsWith(cookieName + "="));
    if (values.length === 1) {
      const token = values[0].slice(cookieName.length + 1);
      if (/^[a-f0-9]{64}$/.test(token)) {
        await input.store.revokeByTokenHash(await digest(token), (input.now ?? new Date()).toISOString());
      }
    }
  }
  return clearAdminSessionCookie(cookieName);
}
