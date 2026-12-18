import { strict as assert } from "node:assert";
import { webcrypto } from "node:crypto";
import {
  decryptTotpSecret, encryptTotpSecret, generateTotpSecret, verifyTotpCode,
  type MfaKeyProvider, type MfaSecretContext,
} from "./mfa-crypto";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });

const run = async (): Promise<void> => {
const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const rfc = await verifyTotpCode(rfcSecret, "94287082", 59_000, { digits: 8, window: 0 });
assert.deepEqual(rfc, { acceptedStep: 1 });
assert.equal(await verifyTotpCode(rfcSecret, "94287081", 59_000, { digits: 8, window: 0 }), null);
assert.equal(await verifyTotpCode(rfcSecret, "94287082", 59_000, { digits: 8, window: 0, stepSeconds: 0 }), null);
assert.deepEqual(await verifyTotpCode(rfcSecret, "94287082", 89_000, { digits: 8, window: 1 }), { acceptedStep: 1 });
assert.equal(await verifyTotpCode(rfcSecret, "bad", 59_000), null);
const secret = generateTotpSecret();
assert.equal(secret.length, 32);
assert.equal(await verifyTotpCode(secret, "bad", 1_700_000_000_000), null);

const keyBytes = webcrypto.getRandomValues(new Uint8Array(32));
const provider: MfaKeyProvider = {
  async createEncryptionKey() { return { key: new Uint8Array(keyBytes), keyVersion: "test-v1" }; },
  async loadDecryptionKey(version) { assert.equal(version, "test-v1"); return new Uint8Array(keyBytes); },
};
const context: MfaSecretContext = {
  organisationId: "org-1", userId: "user-1", factorId: "factor-1",
};
const envelope = await encryptTotpSecret(secret, context, provider);
assert.equal(envelope.nonce.length, 12);
assert.ok(envelope.ciphertext.length > secret.length);
assert.equal(await decryptTotpSecret(envelope, context, provider), secret);
await assert.rejects(() => decryptTotpSecret(envelope, { ...context, userId: "other-user" }, provider));
const tampered = { ...envelope, ciphertext: new Uint8Array(envelope.ciphertext) };
tampered.ciphertext[0] ^= 1;
await assert.rejects(() => decryptTotpSecret(tampered, context, provider));
console.log("mfa-crypto: RFC 6238 vector, malformed codes, AES-256-GCM AAD binding and tamper tests passed");

};

run().catch(error => { console.error(error); process.exitCode = 1; });
