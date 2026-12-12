import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, readFile, writeFile, link, unlink, lstat, open } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { sha256 } from "./manifest.mjs";

const MAGIC = Buffer.from("IRO1");
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

function objectPath(root, objectId) {
  if (typeof objectId !== "string" || objectId.length === 0 || objectId.includes("\\") || objectId.startsWith("/")) {
    throw new TypeError("objectId must be a safe relative POSIX path");
  }
  const parts = objectId.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new TypeError("objectId contains an unsafe path segment");
  }
  const base = resolve(root);
  const target = resolve(base, ...parts);
  if (!target.startsWith(base + sep)) throw new TypeError("objectId escapes storage root");
  return target;
}

async function assertRoot(root) {
  const info = await lstat(root);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("storage root must be a real directory, not a symlink");
}

async function checkParents(root, destination, { create = false } = {}) {
  await assertRoot(root);
  const segments = destination.slice(root.length).split(sep).slice(1, -1);
  let current = root;
  for (const segment of segments) {
    current = resolve(current, segment);
    if (create) {
      try { await mkdir(current, { mode: 0o700 }); }
      catch (error) { if (error.code !== "EEXIST") throw error; }
    }
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("storage path contains a non-directory or symlink");
  }
}

function requireKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new TypeError("encryptionKey must be a 32-byte Buffer supplied by an authorised secret manager");
  }
}

export function createEncryptedFilesystemAdapter({ root, encryptionKey }) {
  if (typeof root !== "string" || root.length === 0) throw new TypeError("root is required");
  requireKey(encryptionKey);
  const base = resolve(root);

  return Object.freeze({
    async put(objectId, plaintext) {
      const destination = objectPath(base, objectId);
      const bytes = Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(plaintext);
      await mkdir(base, { recursive: true, mode: 0o700 });
      await checkParents(base, destination, { create: true });
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
      const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
      const envelope = Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), ciphertext]);
      const temporary = destination + ".iro-" + randomBytes(12).toString("hex") + ".tmp";
      try {
        await writeFile(temporary, envelope, { flag: "wx", mode: 0o600 });
        await link(temporary, destination);
      } finally {
        await unlink(temporary).catch(() => {});
      }
      return { objectId, sizeBytes: bytes.byteLength, sha256: sha256(bytes), encrypted: true };
    },

    async get(objectId) {
      const source = objectPath(base, objectId);
      await checkParents(base, source);
      const handle = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let envelope;
      try {
        if (!(await handle.stat()).isFile()) throw new Error("encrypted object is not a regular file");
        envelope = await handle.readFile();
      } finally {
        await handle.close();
      }
      if (envelope.length < MAGIC.length + NONCE_BYTES + TAG_BYTES || !envelope.subarray(0, 4).equals(MAGIC)) {
        throw new Error("invalid IRO encrypted object envelope");
      }
      const nonceStart = MAGIC.length;
      const tagStart = nonceStart + NONCE_BYTES;
      const ciphertextStart = tagStart + TAG_BYTES;
      const decipher = createDecipheriv("aes-256-gcm", encryptionKey, envelope.subarray(nonceStart, tagStart));
      decipher.setAuthTag(envelope.subarray(tagStart, ciphertextStart));
      return Buffer.concat([decipher.update(envelope.subarray(ciphertextStart)), decipher.final()]);
    },

    async verify(objectId, expectedSha256) {
      const plaintext = await this.get(objectId);
      const digest = sha256(plaintext);
      return { valid: digest === expectedSha256, sizeBytes: plaintext.byteLength, sha256: digest };
    },
  });
}
