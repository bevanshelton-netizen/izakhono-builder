export type OneTimeTokenPurpose = "invitation" | "password_reset";

export interface GeneratedOneTimeToken {
  /** Display or deliver once only. Never log or persist this value. */
  token: string;
  /** Persist only this SHA-256 digest in auth_one_time_tokens.token_hash. */
  tokenHash: string;
  purpose: OneTimeTokenPurpose;
  issuedAt: string;
  expiresAt: string;
}

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const PURPOSE_TTL_MS: Record<OneTimeTokenPurpose, number> = {
  invitation: 24 * 60 * 60 * 1000,
  password_reset: 30 * 60 * 1000,
};

/** Generate a 256-bit opaque URL-safe token and its database lookup digest. */
export async function generateOneTimeToken(
  purpose: OneTimeTokenPurpose,
  now = new Date(),
): Promise<GeneratedOneTimeToken> {
  if (purpose !== "invitation" && purpose !== "password_reset") {
    throw new TypeError("Unsupported one-time token purpose");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new TypeError("A valid issue time is required");
  }

  const bytes = new Uint8Array(TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  bytes.fill(0);
  const token = btoa(binary).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
  const issuedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + PURPOSE_TTL_MS[purpose]).toISOString();
  return { token, tokenHash: await hashOneTimeToken(token), purpose, issuedAt, expiresAt };
}

/** Hash a generated token before database persistence or indexed lookup. */
export async function hashOneTimeToken(token: string): Promise<string> {
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) {
    throw new TypeError("Invalid one-time token format");
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/** Defensive expiry check for a token row already loaded by a trusted server adapter. */
export function isOneTimeTokenUsable(
  record: { purpose: OneTimeTokenPurpose; issuedAt: string; expiresAt: string; consumedAt: string | null },
  now: Date,
): boolean {
  if (!record || (record.purpose !== "invitation" && record.purpose !== "password_reset")) return false;
  const issued = Date.parse(record.issuedAt);
  const expires = Date.parse(record.expiresAt);
  const current = now instanceof Date ? now.getTime() : Number.NaN;
  if (![issued, expires, current].every(Number.isFinite)) return false;
  if (record.consumedAt !== null) return false;
  if (expires <= current || issued > current || expires <= issued) return false;
  return expires - issued <= PURPOSE_TTL_MS[record.purpose];
}
