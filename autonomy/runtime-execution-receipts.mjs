import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const SCHEMA = 'izakhono.runtime-execution-receipt/v1';
const LEDGER_SCHEMA = 'izakhono.runtime-execution-ledger/v1';
const TERMINAL = new Set(['released', 'failed']);
const TRANSITIONS = {
  absent: new Set(['started']),
  started: new Set(['checkpointed', 'released', 'failed']),
  checkpointed: new Set(['started', 'released', 'failed']),
  released: new Set(),
  failed: new Set(),
};

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}

function digest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(value))).digest('hex');
}

export function verifyExecutionReceipt(envelope, { trustedKeys = {}, now = Date.now(), maxAgeMs = 300_000 } = {}) {
  if (!envelope || typeof envelope !== 'object' || !envelope.payload) {
    throw new Error('signed execution receipt is required');
  }
  const { payload, keyId, signature } = envelope;
  if (payload.schema !== SCHEMA) throw new Error('unsupported execution receipt schema');
  if (typeof keyId !== 'string' || typeof trustedKeys[keyId] !== 'string') {
    throw new Error('execution receipt signing key is not trusted');
  }
  for (const field of ['operationId', 'workloadId', 'executorId']) {
    if (typeof payload[field] !== 'string' || !payload[field].trim()) throw new Error(`execution receipt ${field} is required`);
  }
  if (!Number.isSafeInteger(payload.sequence) || payload.sequence < 1) {
    throw new Error('execution receipt sequence must be a positive safe integer');
  }
  if (!['started', 'checkpointed', 'released', 'failed'].includes(payload.state)) {
    throw new Error('execution receipt state is not recognized');
  }
  const observedAt = Date.parse(payload.observedAt || '');
  if (!Number.isFinite(observedAt) || observedAt > now + 15_000 || now - observedAt > maxAgeMs) {
    throw new Error('execution receipt is stale or has an invalid timestamp');
  }
  if (payload.state === 'checkpointed') {
    const artifact = payload.checkpointArtifact;
    if (!artifact || typeof artifact.uri !== 'string' || !artifact.uri.trim() ||
        typeof artifact.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(artifact.sha256)) {
      throw new Error('checkpoint receipt requires a durable artifact URI and SHA-256 digest');
    }
  } else if (payload.checkpointArtifact !== undefined && payload.checkpointArtifact !== null) {
    throw new Error('checkpoint artifact is only valid for checkpointed receipts');
  }
  let publicKey;
  try { publicKey = crypto.createPublicKey(trustedKeys[keyId]); }
  catch { throw new Error('execution receipt trusted key is invalid'); }
  if (publicKey.asymmetricKeyType !== 'ed25519') throw new Error('execution receipt key must use Ed25519');
  const bytes = Buffer.from(JSON.stringify(canonicalize(payload)));
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature) ||
      !crypto.verify(null, bytes, publicKey, Buffer.from(signature, 'base64'))) {
    throw new Error('execution receipt signature verification failed');
  }
  return Object.freeze({ ...payload, verified: true, keyId, receiptDigest: digest(payload) });
}

async function readLedger(filePath) {
  try {
    const ledger = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (ledger?.schema !== LEDGER_SCHEMA || !ledger.operations || !ledger.workloads ||
        typeof ledger.operations !== 'object' || typeof ledger.workloads !== 'object' ||
        Array.isArray(ledger.operations) || Array.isArray(ledger.workloads)) {
      throw new Error('execution ledger is malformed');
    }
    return ledger;
  } catch (error) {
    if (error.code === 'ENOENT') return { schema: LEDGER_SCHEMA, operations: {}, workloads: {} };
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
      return async () => { await handle.close(); await fs.unlink(lockPath); };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('execution ledger is locked; refusing to apply receipt');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
}

/**
 * Apply a verified signed executor receipt exactly once. ledgerPath must be
 * IZAKHONO-owned durable storage, access-restricted and shared by all control
 * plane replicas. Stale lock files fail closed and require operator recovery.
 */
export async function applyExecutionReceipt(envelope, {
  trustedKeys = {}, ledgerPath, now = Date.now(), maxAgeMs = 300_000, lockTimeoutMs = 2_000,
} = {}) {
  if (typeof ledgerPath !== 'string' || !ledgerPath.trim()) throw new TypeError('durable execution ledgerPath is required');
  const receipt = verifyExecutionReceipt(envelope, { trustedKeys, now, maxAgeMs });
  const directory = path.dirname(ledgerPath);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const release = await acquireLock(`${ledgerPath}.lock`, lockTimeoutMs);
  try {
    const ledger = await readLedger(ledgerPath);
    const priorOperation = ledger.operations[receipt.operationId];
    if (priorOperation) {
      if (priorOperation.receiptDigest !== receipt.receiptDigest) {
        throw new Error('operationId was reused with a conflicting receipt');
      }
      return { accepted: true, idempotent: true, operationId: receipt.operationId, state: priorOperation.state };
    }

    const previous = ledger.workloads[receipt.workloadId];
    const previousSequence = previous?.sequence ?? 0;
    if (receipt.sequence <= previousSequence) throw new Error('execution receipt sequence replay or rollback detected');
    const previousState = previous?.state ?? 'absent';
    if (!TRANSITIONS[previousState]?.has(receipt.state)) {
      throw new Error(`invalid execution state transition: ${previousState} -> ${receipt.state}`);
    }
    if (TERMINAL.has(previousState)) throw new Error(`workload is terminal in state ${previousState}`);

    ledger.operations[receipt.operationId] = {
      workloadId: receipt.workloadId,
      sequence: receipt.sequence,
      state: receipt.state,
      receiptDigest: receipt.receiptDigest,
      acceptedAt: new Date(now).toISOString(),
    };
    ledger.workloads[receipt.workloadId] = {
      sequence: receipt.sequence,
      state: receipt.state,
      executorId: receipt.executorId,
      operationId: receipt.operationId,
      checkpointArtifact: receipt.checkpointArtifact ?? null,
      updatedAt: new Date(now).toISOString(),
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
    return { accepted: true, idempotent: false, operationId: receipt.operationId, workloadId: receipt.workloadId, sequence: receipt.sequence, state: receipt.state };
  } finally {
    await release();
  }
}

export const EXECUTION_RECEIPT_SCHEMA = SCHEMA;
export const EXECUTION_LEDGER_SCHEMA = LEDGER_SCHEMA;
