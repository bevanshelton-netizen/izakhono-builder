import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { validateEdgeConfig, verifyEdgeConfig } from "./config-contract.mjs";

export async function publishSignedConfig({ config, envelope, publicKey, outputDir }) {
  const validation = validateEdgeConfig(config);
  if (!validation.valid) {
    return { published: false, reason: "invalid_config", errors: validation.errors };
  }
  const signature = verifyEdgeConfig(config, envelope, publicKey);
  if (!signature.valid) {
    return { published: false, reason: "invalid_signature", detail: signature.reason };
  }
  if (typeof outputDir !== "string" || !outputDir.trim()) {
    return { published: false, reason: "output_directory_required" };
  }

  const tenantDir = path.resolve(outputDir);
  const target = path.join(tenantDir, config.tenantId + ".json");
  const lockPath = target + ".lock";
  await fs.mkdir(tenantDir, { recursive: true, mode: 0o700 });

  let lock;
  try {
    lock = await fs.open(lockPath, "wx", 0o600);
  } catch (error) {
    if (error?.code === "EEXIST") return { published: false, reason: "publication_in_progress" };
    return { published: false, reason: "publication_lock_failed" };
  }

  const temporary = path.join(tenantDir, "." + config.tenantId + "." + randomUUID() + ".tmp");
  let handle;
  try {
    let currentRevision = 0;
    try {
      const current = JSON.parse(await fs.readFile(target, "utf8"));
      currentRevision = Number(current?.config?.revision || 0);
      if (!Number.isSafeInteger(currentRevision) || currentRevision < 0) {
        return { published: false, reason: "current_state_invalid" };
      }
    } catch (error) {
      if (error?.code !== "ENOENT") {
        return { published: false, reason: "current_state_unreadable" };
      }
    }

    if (config.revision <= currentRevision) {
      return { published: false, reason: "revision_not_newer", currentRevision };
    }

    const bundle = {
      schemaVersion: 1,
      tenantId: config.tenantId,
      revision: config.revision,
      config,
      signature: envelope,
      publishedAt: new Date().toISOString()
    };
    handle = await fs.open(temporary, "wx", 0o600);
    await handle.writeFile(JSON.stringify(bundle) + "\n", "utf8");
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(temporary, target);
    try {
      const directory = await fs.open(tenantDir, "r");
      await directory.sync();
      await directory.close();
    } catch {
      // Directory fsync is not supported on every filesystem; the file itself was synced.
    }
    return { published: true, tenantId: config.tenantId, revision: config.revision, path: target };
  } catch (error) {
    if (handle) await handle.close().catch(() => {});
    await fs.rm(temporary, { force: true }).catch(() => {});
    return { published: false, reason: "atomic_publish_failed", detail: error instanceof Error ? error.message : "unknown error" };
  } finally {
    await lock.close().catch(() => {});
    await fs.rm(lockPath, { force: true }).catch(() => {});
  }
}
