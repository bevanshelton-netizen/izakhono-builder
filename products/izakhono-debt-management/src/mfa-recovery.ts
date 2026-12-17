const CODE_BYTES = 16;
const DEFAULT_COUNT = 10;
const MAX_COUNT = 20;

/** Recovery codes are random 128-bit bearer secrets. Display each code once only. */
export interface GeneratedRecoveryCodes {
  /** Human-readable codes; do not log or persist these values. */
  codes: string[];
  /** SHA-256 hashes suitable for mfa_recovery_codes.code_hash. */
  hashes: string[];
}

function formatCode(bytes: Uint8Array): string {
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("").toUpperCase();
  return hex.match(/.{1,8}/g)!.join("-");
}

function normaliseCode(code: string): string {
  return code.replace(/[\\s-]/g, "").toUpperCase();
}

/** Generate independent codes and hashes. Persist hashes only; show codes once at enrolment. */
export async function generateRecoveryCodes(count = DEFAULT_COUNT): Promise<GeneratedRecoveryCodes> {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_COUNT) {
    throw new RangeError("Recovery-code count must be an integer from 1 to 20");
  }
  const codes: string[] = [];
  const hashes: string[] = [];
  const seen = new Set<string>();
  while (codes.length < count) {
    const bytes = new Uint8Array(CODE_BYTES);
    crypto.getRandomValues(bytes);
    const code = formatCode(bytes);
    bytes.fill(0);
    if (seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
    hashes.push(await hashRecoveryCode(code));
  }
  return { codes, hashes };
}

/** SHA-256 is appropriate here because each recovery code has 128 bits of random entropy. */
export async function hashRecoveryCode(code: string): Promise<string> {
  if (typeof code !== "string") throw new TypeError("Recovery code must be text");
  const normalised = normaliseCode(code);
  if (!/^[A-F0-9]{32}$/.test(normalised)) throw new Error("Invalid recovery code format");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalised)));
  return Array.from(digest, value => value.toString(16).padStart(2, "0")).join("");
}
