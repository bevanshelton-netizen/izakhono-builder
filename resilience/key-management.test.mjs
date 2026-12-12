import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createKeyManagementAdapter } from "./key-management.mjs";

const versions = new Map();
let currentVersion = 1;
const provider = {
  async generateDataKey({ keyAlias }) {
    const plaintextKey = randomBytes(32);
    const keyVersion = "v" + currentVersion++;
    const encryptedDataKey = keyAlias + ":" + keyVersion + ":" + plaintextKey.toString("base64");
    versions.set(encryptedDataKey, Buffer.from(plaintextKey));
    return { plaintextKey, encryptedDataKey, keyVersion };
  },
  async decryptDataKey({ encryptedDataKey }) {
    const key = versions.get(encryptedDataKey);
    if (!key) throw new Error("unknown encrypted data key");
    return Buffer.from(key);
  },
};
const manager = createKeyManagementAdapter({ provider, keyAlias: "iro-test-key" });
const first = await manager.createDataKey({ asset: "synthetic-fixture" });
assert.equal(first.plaintextKey.length, 32);
assert.equal(first.algorithm, "AES-256-GCM");
assert.deepEqual(await manager.unwrapDataKey(first), first.plaintextKey);

const rotated = await manager.rotateDataKey(first, { asset: "synthetic-fixture" });
assert.notDeepEqual(rotated.newPlaintextKey, rotated.oldPlaintextKey);
assert.equal(rotated.previous.keyVersion, first.keyVersion);
assert.notEqual(rotated.current.keyVersion, first.keyVersion);
assert.deepEqual(await manager.unwrapDataKey(rotated.current), rotated.newPlaintextKey);
assert.deepEqual(await manager.unwrapDataKey(rotated.previous), rotated.oldPlaintextKey);

await assert.rejects(() => manager.unwrapDataKey({ ...first, keyAlias: "other-key" }), /invalid/);
const malformedProvider = { async generateDataKey() { return {}; }, async decryptDataKey() { return Buffer.alloc(32); } };
const malformed = createKeyManagementAdapter({ provider: malformedProvider, keyAlias: "bad" });
await assert.rejects(() => malformed.createDataKey(), /32-byte plaintext/);
assert.throws(() => createKeyManagementAdapter({ provider: {}, keyAlias: "x" }), /generateDataKey/);

console.log("IRO key-management tests PASS: envelope creation, unwrap, key-version rotation and provider contract validation");
