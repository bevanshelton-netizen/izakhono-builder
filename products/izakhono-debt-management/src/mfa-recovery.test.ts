import assert from "node:assert/strict";
import { generateRecoveryCodes, hashRecoveryCode } from "./mfa-recovery.ts";

const generated = await generateRecoveryCodes();
assert.equal(generated.codes.length, 10);
assert.equal(generated.hashes.length, 10);
assert.equal(new Set(generated.codes).size, 10);
assert.equal(new Set(generated.hashes).size, 10);
for (let i = 0; i < generated.codes.length; i++) {
  assert.match(generated.codes[i], /^[A-F0-9]{8}(?:-[A-F0-9]{8}){3}$/);
  assert.match(generated.hashes[i], /^[a-f0-9]{64}$/);
  assert.equal(generated.hashes[i], await hashRecoveryCode(generated.codes[i]));
  assert.equal(generated.hashes[i], await hashRecoveryCode(generated.codes[i].toLowerCase()));
  assert.equal(generated.hashes[i], await hashRecoveryCode(generated.codes[i].replace(/-/g, "")));
  assert.equal(generated.hashes[i], await hashRecoveryCode("  " + generated.codes[i].replace(/-/g, " ") + "  "));
}
assert.equal((await generateRecoveryCodes(1)).codes.length, 1);
assert.equal((await generateRecoveryCodes(20)).codes.length, 20);
await assert.rejects(() => generateRecoveryCodes(0), /count/);
await assert.rejects(() => generateRecoveryCodes(21), /count/);
await assert.rejects(() => generateRecoveryCodes(1.5), /count/);
await assert.rejects(() => hashRecoveryCode("not-a-recovery-code"), /format/);
console.log("MFA recovery-code tests PASS: 128-bit codes, unique generation, canonical hashing and validation");
