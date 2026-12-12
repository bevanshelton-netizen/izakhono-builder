import assert from "node:assert/strict";
import { createObjectStore } from "./object-store.mjs";

const bytes = Buffer.from("portable object-store fixture");
const digest = "f".repeat(64);
const memory = new Map();
const adapter = {
  async put(objectId, value) {
    if (memory.has(objectId)) throw new Error("already exists");
    memory.set(objectId, Buffer.from(value));
    return { objectId, sizeBytes: value.length, sha256: digest, encrypted: true };
  },
  async get(objectId) {
    if (!memory.has(objectId)) throw new Error("missing");
    return memory.get(objectId);
  },
  async verify(objectId) {
    return { valid: memory.has(objectId), sizeBytes: memory.get(objectId)?.length ?? 0, sha256: digest };
  },
};
const store = createObjectStore(adapter);
const receipt = await store.put("fixture/one", bytes);
assert.equal(receipt.sizeBytes, bytes.length);
assert.deepEqual(await store.get("fixture/one"), bytes);
assert.equal((await store.verify("fixture/one", digest)).valid, true);
assert.throws(() => createObjectStore({ put() {} }), /must implement get/);
await assert.rejects(() => store.put("", bytes), /objectId is required/);
console.log("IRO object-store contract tests PASS");
