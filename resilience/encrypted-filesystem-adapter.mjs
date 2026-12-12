import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, link, unlink, lstat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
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

async function ensureSafeDirectories(root, destination) {
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
    throw new Error("storage root must be a real directory, not a symlink");
  }
  const relative = destination.slice(root.length).split(sep).slice(1, -1);
  let current = root;
  for (const segment of relative) {
    current = resolve(current, segment);
    try {
      await mkdir(current, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error("storage path contains a non-directory or symlink");
    }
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
      await ensureSafeDirectories(base, destination);
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv("aes-256-gcm", encryptionKey, nonce);
      const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
      const envelope = Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), ciphertext]);
      const temporary = destination + ".iro-" + randomBytes(12).toString("hex") + ".tmp";
      try {
        await writeFile(temporary, envelope, { flag: "wx", mode: 0o600 });
        // link() creates the final name atomically and fails if it already exists.
        await link(temporary, destination);
      } finally {
        await unlink(temporary).catch(() => {});
      }
      return { objectId, sizeBytes: bytes.byteLength, sha256: sha256(bytes), encrypted: true };
    },

    async get(objectId) {
      const source = objectPath(base, objectId);
      const envelope = await readFile(source);
      if (envelope.length < MAGIC.length + NONCE_BYTES + TAG_BYTES || !envelope.subarray(0, 4).equals(MAGIC)) {
        throw new Error("invalid IRO encrypted object envelope");
      }
      const nonceStart = MAGIC.length;
      const tagStart = nonceStart + NONCE_BYTES;
      const ciphertextStart = tagStart + TAG_BYTES;
      const nonce = envelope.subarray(nonceStart, tagStart);
      const tag = envelope.subarray(tagStart, ciphertextStart);
      const decipher = createDecipheriv("aes-256-gcm", encryptionKey, nonce);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(envelope.subarray(ciphertextStart)), decipher.final()]);
    },

    async verify(objectId, expectedSha256) {
      const plaintext = await this.get(objectId);
      return { valid: sha256(plaintext) === expectedSha256, sizeBytes: plaintext.byteLength, sha256: sha256(plaintext) };
    },
  });
}
