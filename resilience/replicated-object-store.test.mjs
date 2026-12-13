import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReplicatedObjectStore } from "./replicated-object-store.mjs";

const payload = Buffer.from("owned recovery payload");
const hash = createHash("sha256").update(payload).digest("hex");
const makeStore = (providerId, failureDomainId) => {
  const objects = new Map();
  return {
    objects,
    async attest() {
      return {
        independent: true, providerId, failureDomainId,
        attestedAt: "2026-12-13T00:00:00.000Z",
        expiresAt: "2026-12-14T00:00:00.000Z",
      };
    },
    async put(objectId, bytes) {
      const data = Buffer.from(bytes);
      objects.set(objectId, data);
      return { objectId, sizeBytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
    },
    async get(objectId) { return Buffer.from(objects.get(objectId)); },
    async verify(objectId, expected) {
      const data = objects.get(objectId);
      return { valid: !!data && createHash("sha256").update(data).digest("hex") === expected };
    },
  };
};
let instant = Date.parse("2026-12-13T08:00:00.000Z");
const primary = makeStore("IZAKHONO-OWNED-STORE-A", "failure-domain-a");
const replica = makeStore("IZAKHONO-OWNED-STORE-B", "failure-domain-b");
const store = createReplicatedObjectStore({ primary, replica, now: () => instant });

const attestation = await store.attest();
assert.equal(attestation.independent, true);
assert.equal(attestation.replicaCount, 2);
const receipt = await store.put("recovery/app.bin", payload);
assert.equal(receipt.replicated, true);
assert.equal(primary.objects.has("recovery/app.bin"), true);
assert.equal(replica.objects.has("recovery/app.bin"), true);
assert.equal((await store.verify("recovery/app.bin", hash)).valid, true);
assert.deepEqual(await store.get("recovery/app.bin"), payload);

primary.get = async () => { throw new Error("primary unavailable"); };
assert.deepEqual(await store.get("recovery/app.bin"), payload);

const sameDomain = makeStore("IZAKHONO-OWNED-STORE-C", "same");
const unsafe = createReplicatedObjectStore({ primary: makeStore("STORE-X", "same"), replica: sameDomain, now: () => instant });
await assert.rejects(unsafe.attest(), /distinct providers and failure domains/);

const unavailableReplica = makeStore("STORE-D", "failure-domain-d");
const replicaPut = unavailableReplica.put.bind(unavailableReplica);
let rejectReplicaWrite = true;
unavailableReplica.put = async (...args) => {
  if (rejectReplicaWrite) throw new Error("replica write unavailable");
  return replicaPut(...args);
};
const partialPrimary = makeStore("STORE-C", "failure-domain-c");
const failClosed = createReplicatedObjectStore({ primary: partialPrimary, replica: unavailableReplica, now: () => instant });
await assert.rejects(failClosed.put("recovery/app.bin", payload), /failed closed/);
assert.equal(partialPrimary.objects.has("recovery/app.bin"), true);
assert.equal(unavailableReplica.objects.has("recovery/app.bin"), false);
rejectReplicaWrite = false;
const retried = await failClosed.put("recovery/app.bin", payload);
assert.equal(retried.replicated, true);
assert.equal(unavailableReplica.objects.has("recovery/app.bin"), true);
assert.equal((await failClosed.verify("recovery/app.bin", hash)).valid, true);

const expired = makeStore("STORE-E", "failure-domain-e");
expired.attest = async () => ({
  independent: true, providerId: "STORE-E", failureDomainId: "failure-domain-e",
  attestedAt: "2026-12-10T00:00:00.000Z", expiresAt: "2026-12-11T00:00:00.000Z",
});
const stale = createReplicatedObjectStore({ primary: makeStore("STORE-F", "failure-domain-f"), replica: expired, now: () => instant });
await assert.rejects(stale.attest(), /expired or invalid/);

console.log("replicated object-store tests: PASS");
