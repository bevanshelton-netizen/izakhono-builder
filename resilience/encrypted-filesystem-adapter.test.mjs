import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createEncryptedFilesystemAdapter } from "./encrypted-filesystem-adapter.mjs";
import { sha256 } from "./manifest.mjs";

const root = await mkdtemp(join(tmpdir(), "izakhono-iro-"));
const outside = await mkdtemp(join(tmpdir(), "izakhono-iro-outside-"));
const key = randomBytes(32);
const payload = Buffer.from("synthetic IRO recovery object");
try {
  const store = createEncryptedFilesystemAdapter({ root, encryptionKey: key });
  const saved = await store.put("test/asset.json", payload);
  assert.equal(saved.encrypted, true);
  assert.equal(saved.sha256, sha256(payload));
  assert.deepEqual(await store.get("test/asset.json"), payload);
  assert.equal((await store.verify("test/asset.json", sha256(payload))).valid, true);
  await assert.rejects(() => store.put("test/asset.json", payload));
  await assert.rejects(() => store.get("../escape"));
  await assert.rejects(() => store.get("/absolute"));
  const raw = await readFile(join(root, "test/asset.json"));
  assert.equal(raw.includes(payload), false);

  const wrongKeyStore = createEncryptedFilesystemAdapter({ root, encryptionKey: randomBytes(32) });
  await assert.rejects(() => wrongKeyStore.get("test/asset.json"));

  await writeFile(join(outside, "secret.bin"), payload);
  await symlink(outside, join(root, "linked"), "dir");
  await assert.rejects(() => store.get("linked/secret.bin"), /symlink/);
  await symlink(join(outside, "secret.bin"), join(root, "file-link"));
  await assert.rejects(() => store.get("file-link"));
  await assert.rejects(() => store.put("linked/new.bin", payload), /symlink/);
} finally {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
}
console.log("IRO encrypted filesystem adapter tests PASS: AES-256-GCM, authentication, path traversal, symlink reads/writes and no-overwrite");
