import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const SCHEMA = 'izakhono.runtime-inventory-version-ledger/v1';

function validIdentity(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') throw new TypeError('verified inventory snapshot is required');
  const inventoryId = snapshot.inventoryId;
  const version = snapshot.version;
  if (typeof inventoryId !== 'string' || !inventoryId.trim()) throw new TypeError('inventoryId is required');
  if (!Number.isSafeInteger(version) || version < 1) throw new TypeError('inventory version must be a positive safe integer');
  return { inventoryId, version };
}

function digestSnapshot(snapshot) {
  return crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

async function readLedger(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const ledger = JSON.parse(raw);
    if (ledger?.schema !== SCHEMA || !ledger.entries || typeof ledger.entries !== 'object' || Array.isArray(ledger.entries)) {
      throw new Error('inventory version ledger is malformed');
    }
    for (const [id, entry] of Object.entries(ledger.entries)) {
      if (!id || !Number.isSafeInteger(entry?.version) || entry.version < 1 || !/^[a-f0-9]{64}$/.test(entry?.digest ?? '')) {
        throw new Error('inventory version ledger contains an invalid entry');
      }
    }
    return ledger;
  } catch (error) {
    if (error.code === 'ENOENT') return { schema: SCHEMA, entries: {} };
    throw error;
  }
}

async function acquireLock(lockPath, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      const handle = await fs.open(lockPath, 'wx', 0o600);
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
      await handle.sync();
      return async () => {
        await handle.close();
        await fs.unlink(lockPath);
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('inventory version ledger is locked; refusing to accept capacity evidence');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
}

/**
 * Atomically accepts a strictly newer, already-signature-verified inventory snapshot.
 * The caller must place ledgerPath on IZAKHONO-owned durable storage with restrictive
 * directory permissions and retain it across control-plane restarts and failover.
 * A leftover lock after an abrupt process death intentionally fails closed.
 */
export async function acceptInventoryVersion(snapshot, {
  ledgerPath,
  lockTimeoutMs = 2000,
  now = Date.now(),
} = {}) {
  const { inventoryId, version } = validIdentity(snapshot);
  if (typeof ledgerPath !== 'string' || !ledgerPath.trim()) throw new TypeError('durable ledgerPath is required');
  if (!Number.isSafeInteger(lockTimeoutMs) || lockTimeoutMs < 0) throw new TypeError('lockTimeoutMs must be a non-negative safe integer');

  const directory = path.dirname(ledgerPath);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const lockPath = `${ledgerPath}.lock`;
  const release = await acquireLock(lockPath, lockTimeoutMs);
  try {
    const ledger = await readLedger(ledgerPath);
    const digest = digestSnapshot(snapshot);
    const previous = ledger.entries[inventoryId];
    if (previous && version <= previous.version) {
      const reason = version === previous.version && digest === previous.digest
        ? 'inventory snapshot replay detected'
        : 'inventory version rollback or conflicting replay detected';
      throw new Error(reason);
    }

    ledger.entries[inventoryId] = {
      version,
      digest,
      acceptedAt: new Date(now).toISOString(),
    };
    const temporaryPath = `${ledgerPath}.tmp.${process.pid}.${crypto.randomUUID()}`;
    let handle;
    try {
      handle = await fs.open(temporaryPath, 'wx', 0o600);
      await handle.writeFile(`${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
      await handle.sync();
      await handle.close();
      handle = undefined;
      await fs.rename(temporaryPath, ledgerPath);
      const directoryHandle = await fs.open(directory, 'r');
      try { await directoryHandle.sync(); } finally { await directoryHandle.close(); }
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await fs.unlink(temporaryPath).catch(() => {});
      throw error;
    }
    return { accepted: true, inventoryId, version, digest };
  } finally {
    await release();
  }
}

export const INVENTORY_VERSION_LEDGER_SCHEMA = SCHEMA;
