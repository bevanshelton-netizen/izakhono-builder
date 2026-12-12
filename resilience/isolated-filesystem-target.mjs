import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, lstat, open, link, unlink, rm } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { sha256 } from "./manifest.mjs";

function safeParts(objectId) {
  if (typeof objectId !== "string" || !objectId || objectId.startsWith("/") ||
      objectId.includes("\\") || /[\u0000-\u001f\u007f]/.test(objectId)) {
    throw new TypeError("objectId must be a safe relative POSIX path");
  }
  const parts = objectId.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || !/^[A-Za-z0-9._-]+$/.test(part))) {
    throw new TypeError("objectId contains an unsafe path segment");
  }
  return parts;
}

async function assertDirectory(path) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error("isolated staging path contains a non-directory or symlink");
  }
}

async function ensureParents(root, destination) {
  await assertDirectory(root);
  const relative = destination.slice(root.length + 1);
  const segments = relative.split(sep).slice(0, -1);
  let current = root;
  for (const segment of segments) {
    current = resolve(current, segment);
    try {
      await mkdir(current, { mode: 0o700 });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    await assertDirectory(current);
  }
}

export function createIsolatedFilesystemTarget({
  root,
  targetId,
  attestIsolation,
}) {
  if (typeof root !== "string" || !root.trim()) throw new TypeError("root is required");
  if (typeof targetId !== "string" || !targetId.trim()) throw new TypeError("targetId is required");
  if (typeof attestIsolation !== "function") {
    throw new TypeError("an independent isolation attestor is required");
  }

  const base = resolve(root);
  const stagedByPlan = new Map();

  return Object.freeze({
    async attest() {
      const attestation = await attestIsolation({ targetId, root: base });
      if (!attestation || attestation.isolated !== true ||
          attestation.separateFailureDomain !== true ||
          attestation.productionConnected !== false ||
          typeof attestation.attestorId !== "string" || !attestation.attestorId.trim() ||
          typeof attestation.isolationDomainId !== "string" || !attestation.isolationDomainId.trim() ||
          !Number.isFinite(Date.parse(attestation.attestedAt)) ||
          !Number.isFinite(Date.parse(attestation.expiresAt)) ||
          Date.parse(attestation.attestedAt) > Date.now() ||
          Date.parse(attestation.expiresAt) <= Date.now()) {
        throw new Error("independent isolation attestation is incomplete, expired or invalid");
      }
      return { ...attestation, targetId };
    },

    async stage(operation, bytes) {
      if (!operation || typeof operation.objectId !== "string" ||
          !/^[a-f0-9]{64}$/.test(operation.expectedSha256) ||
          !Number.isSafeInteger(operation.expectedSizeBytes) || operation.expectedSizeBytes < 0) {
        throw new TypeError("valid restore operation is required");
      }
      const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
      if (data.byteLength !== operation.expectedSizeBytes ||
          sha256(data) !== operation.expectedSha256) {
        throw new Error("staging input does not match the approved recovery digest and size");
      }
      const parts = safeParts(operation.objectId);
      await mkdir(base, { recursive: true, mode: 0o700 });
      await assertDirectory(base);
      const destination = resolve(base, ...parts);
      if (!destination.startsWith(base + sep)) throw new Error("staging path escapes isolated root");
      await ensureParents(base, destination);

      const temporary = destination + ".iro-" + randomBytes(12).toString("hex") + ".tmp";
      try {
        const handle = await open(temporary, "wx", 0o600);
        try {
          await handle.writeFile(data);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await link(temporary, destination);
      } finally {
        await unlink(temporary).catch(() => {});
      }

      const ids = stagedByPlan.get(operation.planId ?? "unbound") ?? new Set();
      ids.add(operation.objectId);
      stagedByPlan.set(operation.planId ?? "unbound", ids);
      return {
        objectId: operation.objectId,
        sha256: sha256(data),
        sizeBytes: data.byteLength,
      };
    },

    async verify(objectId, expectedSha256) {
      const parts = safeParts(objectId);
      const destination = resolve(base, ...parts);
      if (!destination.startsWith(base + sep)) throw new Error("staging path escapes isolated root");
      await ensureParents(base, destination);
      const handle = await open(destination, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let bytes;
      try {
        if (!(await handle.stat()).isFile()) throw new Error("staged object is not a regular file");
        bytes = await handle.readFile();
      } finally {
        await handle.close();
      }
      const digest = sha256(bytes);
      return { valid: digest === expectedSha256, sizeBytes: bytes.byteLength, sha256: digest };
    },

    async cleanup({ planId, stagedObjectIds }) {
      if (typeof planId !== "string" || !Array.isArray(stagedObjectIds)) {
        throw new TypeError("planId and stagedObjectIds are required for cleanup");
      }
      const tracked = stagedByPlan.get(planId) ?? new Set();
      for (const objectId of stagedObjectIds) {
        if (!tracked.has(objectId)) continue;
        const destination = resolve(base, ...safeParts(objectId));
        if (!destination.startsWith(base + sep)) throw new Error("cleanup path escapes isolated root");
        await ensureParents(base, destination);
        await rm(destination, { force: true });
        tracked.delete(objectId);
      }
      if (tracked.size === 0) stagedByPlan.delete(planId);
      else stagedByPlan.set(planId, tracked);
      return { cleaned: stagedObjectIds.every((id) => !tracked.has(id)) };
    },
  });
}
