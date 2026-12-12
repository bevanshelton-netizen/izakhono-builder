import assert from "node:assert/strict";
import { captureDatabaseSnapshot } from "./database-consistency.mjs";

const bytes = Buffer.from("database snapshot payload");
const session = { snapshotId: "snapshot-001", transactionId: "tx-001" };
let ended = 0;
const adapter = {
  async beginSnapshot() { return session; },
  async exportSnapshot() {
    return { objects: [{ objectId: "db/schema.sql", mediaType: "application/sql", bytes }] };
  },
  async verifySnapshot() {
    return {
      valid: true,
      snapshotId: "snapshot-001",
      transactionId: "tx-001",
      schemaVersion: "schema-v7",
      capturedAt: "2026-12-12T00:00:00.000Z",
    };
  },
  async endSnapshot() { ended += 1; },
};

const snapshot = await captureDatabaseSnapshot({ adapter, assetId: "ledger-service" });
assert.equal(snapshot.consistency, "database-transaction-consistent");
assert.equal(snapshot.snapshotId, session.snapshotId);
assert.equal(snapshot.objects[0].descriptor.sizeBytes, bytes.byteLength);
assert.equal(ended, 1);

const invalidAdapter = {
  ...adapter,
  async verifySnapshot() {
    return {
      valid: false,
      snapshotId: "snapshot-001",
      transactionId: "tx-001",
      schemaVersion: "schema-v7",
      capturedAt: "2026-12-12T00:00:00.000Z",
    };
  },
};
await assert.rejects(
  captureDatabaseSnapshot({ adapter: invalidAdapter, assetId: "ledger-service" }),
  /consistency verification failed/,
);
assert.equal(ended, 2);

const mismatchedAdapter = {
  ...adapter,
  async verifySnapshot() {
    return {
      valid: true,
      snapshotId: "snapshot-other",
      transactionId: "tx-001",
      schemaVersion: "schema-v7",
      capturedAt: "2026-12-12T00:00:00.000Z",
    };
  },
};
await assert.rejects(
  captureDatabaseSnapshot({ adapter: mismatchedAdapter, assetId: "ledger-service" }),
  /bound to a different snapshot/,
);
assert.equal(ended, 3);

const brokenAdapter = {
  ...adapter,
  async exportSnapshot() { return { objects: [] }; },
};
await assert.rejects(
  captureDatabaseSnapshot({ adapter: brokenAdapter, assetId: "ledger-service" }),
  /no snapshot objects/,
);
assert.equal(ended, 4);

console.log("database consistency contract tests passed");
