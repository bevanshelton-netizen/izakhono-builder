const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const encoder = new TextEncoder();

/** Copy bytes into a plain ArrayBuffer accepted by Web Crypto DOM typings. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/** Copy typed-array bytes into an ArrayBuffer accepted by Web Crypto DOM typings. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export interface MfaSecretContext { organisationId: string; userId: string; factorId: string; }
export interface MfaKeyProvider {
  createEncryptionKey(): Promise<{ key: Uint8Array; keyVersion: string }>;
  loadDecryptionKey(keyVersion: string): Promise<Uint8Array>;
}
export interface EncryptedMfaSecret { ciphertext: Uint8Array; nonce: Uint8Array; keyVersion: string; }

function encodeBase32(bytes: Uint8Array): string {
  let buffer = 0, bits = 0, output = "";
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte; bits += 8;
    while (bits >= 5) { output += BASE32[(buffer >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += BASE32[(buffer << (5 - bits)) & 31];
  return output;
}
function decodeBase32(value: string): Uint8Array {
  const normalized = value.toUpperCase().replace(/=+$/g, "").replace(/\s/g, "");
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) throw new Error("Invalid base32 TOTP secret");
  let buffer = 0, bits = 0;
  const output: number[] = [];
  for (const char of normalized) {
    buffer = (buffer << 5) | BASE32.indexOf(char); bits += 5;
    if (bits >= 8) { output.push((buffer >>> (bits - 8)) & 255); bits -= 8; }
  }
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) throw new Error("Non-canonical base32 TOTP secret");
  return Uint8Array.from(output);
}
function contextData(context: MfaSecretContext): Uint8Array {
  if (![context.organisationId, context.userId, context.factorId].every(x => typeof x === "string" && x.length > 0 && x.length <= 128))
    throw new Error("Invalid MFA secret context");
  return encoder.encode("IZAKHONO-DEBT-MFA:v1:" + context.organisationId + ":" + context.userId + ":" + context.factorId);
}
function equalConstantTime(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Generate a 160-bit TOTP seed. Display the returned secret only during enrolment. */
export function generateTotpSecret(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return encodeBase32(bytes);
}

/** RFC 6238 / RFC 4226 HOTP dynamic truncation, SHA-1, 30-second default step. */
export async function verifyTotpCode(
  secretBase32: string,
  suppliedCode: string,
  nowMs: number,
  options: { digits?: 6 | 8; stepSeconds?: number; window?: number } = {},
): Promise<{ acceptedStep: number } | null> {
  const digits = options.digits ?? 6;
  const stepSeconds = options.stepSeconds ?? 30;
  const window = options.window ?? 1;
  if (!/^\d{6}$|^\d{8}$/.test(suppliedCode) || suppliedCode.length !== digits ||
      !Number.isFinite(nowMs) || nowMs < 0 || !Number.isInteger(stepSeconds) || stepSeconds < 1 ||
      !Number.isInteger(window) || window < 0 || window > 2) return null;
  let secret: Uint8Array;
  try { secret = decodeBase32(secretBase32); } catch { return null; }
  if (secret.length < 16 || secret.length > 64) return null;
  const key = await crypto.subtle.importKey("raw", toArrayBuffer(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  secret.fill(0);
  const currentStep = Math.floor(nowMs / 1000 / stepSeconds);
  let matched: number | null = null;
  for (let offset = -window; offset <= window; offset++) {
    const candidateStep = currentStep + offset;
    if (candidateStep < 0) continue;
    const counter = new Uint8Array(8);
    let value = BigInt(candidateStep);
    for (let i = 7; i >= 0; i--) { counter[i] = Number(value & 255n); value >>= 8n; }
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, toArrayBuffer(counter)));
    const offsetIndex = digest[digest.length - 1] & 0x0f;
    const binary = ((digest[offsetIndex] & 0x7f) << 24) |
      ((digest[offsetIndex + 1] & 0xff) << 16) |
      ((digest[offsetIndex + 2] & 0xff) << 8) |
      (digest[offsetIndex + 3] & 0xff);
    const code = String(binary % (10 ** digits)).padStart(digits, "0");
    if (equalConstantTime(code, suppliedCode)) matched = matched === null ? candidateStep : Math.max(matched, candidateStep);
  }
  return matched === null ? null : { acceptedStep: matched };
}

/** AES-256-GCM encrypts a seed using a data key supplied by the external IZAKHONO key service. */
export async function encryptTotpSecret(
  secretBase32: string,
  context: MfaSecretContext,
  provider: MfaKeyProvider,
): Promise<EncryptedMfaSecret> {
  decodeBase32(secretBase32);
  const generated = await provider.createEncryptionKey();
  if (!(generated.key instanceof Uint8Array) || generated.key.length !== 32 ||
      typeof generated.keyVersion !== "string" || !generated.keyVersion.trim())
    throw new Error("Key provider returned invalid AES-256 key material");
  const keyBytes = new Uint8Array(generated.key);
  try {
    const key = await crypto.subtle.importKey("raw", toArrayBuffer(keyBytes), { name: "AES-GCM" }, false, ["encrypt"]);
    const nonce = new Uint8Array(12);
    crypto.getRandomValues(nonce);
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce), additionalData: toArrayBuffer(contextData(context)), tagLength: 128 },
      key,
      toArrayBuffer(encoder.encode(secretBase32)),
    );
    return { ciphertext: new Uint8Array(encrypted), nonce, keyVersion: generated.keyVersion };
  } finally { keyBytes.fill(0); }
}

export async function decryptTotpSecret(
  encrypted: EncryptedMfaSecret,
  context: MfaSecretContext,
  provider: MfaKeyProvider,
): Promise<string> {
  if (!(encrypted.nonce instanceof Uint8Array) || encrypted.nonce.length !== 12 ||
      !(encrypted.ciphertext instanceof Uint8Array) || encrypted.ciphertext.length < 17 ||
      !encrypted.keyVersion.trim()) throw new Error("Invalid encrypted MFA secret envelope");
  const keyMaterial = await provider.loadDecryptionKey(encrypted.keyVersion);
  if (!(keyMaterial instanceof Uint8Array) || keyMaterial.length !== 32)
    throw new Error("Key provider returned invalid AES-256 key material");
  const keyBytes = new Uint8Array(keyMaterial);
  try {
    const key = await crypto.subtle.importKey("raw", toArrayBuffer(keyBytes), { name: "AES-GCM" }, false, ["decrypt"]);
    const clear = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(encrypted.nonce), additionalData: toArrayBuffer(contextData(context)), tagLength: 128 },
      key,
      toArrayBuffer(encrypted.ciphertext),
    );
    const clearBytes = new Uint8Array(clear);
    try {
      const secret = new TextDecoder("utf-8", { fatal: true }).decode(clearBytes);
      decodeBase32(secret);
      return secret;
    } finally { clearBytes.fill(0); }
  } finally { keyBytes.fill(0); }
}
