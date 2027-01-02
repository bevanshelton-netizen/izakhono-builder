import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyExecutionReceipt } from './runtime-execution-receipts.mjs';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const trustedKeys = { executorTest: publicKey.export({ type: 'spki', format: 'pem' }) };
const now = Date.parse('2027-01-02T15:30:00.000Z');
function receipt({ operationId, workloadId = 'workload-a', sequence, state, checkpointArtifact }) {
  const payload = {
    schema: 'izakhono.runtime-execution-receipt/v1',
    operationId, workloadId, executorId: 'runtime-executor-node01',
    sequence, state,
    observedAt: new Date(now - 1000).toISOString(),
    ...(checkpointArtifact ? { checkpointArtifact } : {}),
  };
  return {
    payload, keyId: 'executorTest',
    signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalize(payload))), privateKey).toString('base64'),
  };
}
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonicalize(value[k])]));
  return value;
}

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'izakhono-execution-ledger-'));
const ledgerPath = path.join(directory, 'receipts.json');
try {
  const start = receipt({ operationId: 'op-start-1', sequence: 1, state: 'started' });
  const accepted = await applyExecutionReceipt(start, { trustedKeys, ledgerPath, now });
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.idempotent, false);

  const duplicate = await applyExecutionReceipt(start, { trustedKeys, ledgerPath, now });
  assert.equal(duplicate.idempotent, true);
  await assert.rejects(
    applyExecutionReceipt(receipt({ operationId: 'op-start-1', sequence: 2, state: 'started' }), { trustedKeys, ledgerPath, now }),
    /reused with a conflicting receipt/,
  );
  await assert.rejects(
    applyExecutionReceipt(receipt({ operationId: 'op-rollback', sequence: 1, state: 'checkpointed', checkpointArtifact: { uri: 'owned://checkpoint/a', sha256: 'a'.repeat(64) } }), { trustedKeys, ledgerPath, now }),
    /sequence replay or rollback/,
  );
  await assert.rejects(
    applyExecutionReceipt(receipt({ operationId: 'op-no-checkpoint', sequence: 2, state: 'checkpointed' }), { trustedKeys, ledgerPath, now }),
    /durable artifact URI and SHA-256/,
  );

  const checkpoint = receipt({
    operationId: 'op-checkpoint-2', sequence: 2, state: 'checkpointed',
    checkpointArtifact: { uri: 'owned://checkpoint/workload-a/2', sha256: 'b'.repeat(64) },
  });
  await applyExecutionReceipt(checkpoint, { trustedKeys, ledgerPath, now });
  await assert.rejects(
    applyExecutionReceipt(receipt({ operationId: 'op-release-wrong', sequence: 4, state: 'released' }), { trustedKeys, ledgerPath, now }),
    /invalid execution state transition: checkpointed -> released/,
  );

  const resume = receipt({ operationId: 'op-resume-3', sequence: 3, state: 'started' });
  await applyExecutionReceipt(resume, { trustedKeys, ledgerPath, now });
  await applyExecutionReceipt(receipt({ operationId: 'op-release-4', sequence: 4, state: 'released' }), { trustedKeys, ledgerPath, now });
  await assert.rejects(
    applyExecutionReceipt(receipt({ operationId: 'op-after-release', sequence: 5, state: 'started' }), { trustedKeys, ledgerPath, now }),
    /invalid execution state transition: released -> started/,
  );

  const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
  assert.equal(ledger.workloads['workload-a'].state, 'released');
  assert.equal(ledger.workloads['workload-a'].sequence, 4);
  assert.equal(ledger.workloads['workload-a'].checkpointArtifact.sha256, 'b'.repeat(64));

  const concurrentPath = path.join(directory, 'concurrent.json');
  const concurrentReceipt = receipt({ operationId: 'op-concurrent', workloadId: 'workload-concurrent', sequence: 1, state: 'started' });
  const concurrent = await Promise.allSettled([
    applyExecutionReceipt(concurrentReceipt, { trustedKeys, ledgerPath: concurrentPath, now }),
    applyExecutionReceipt(concurrentReceipt, { trustedKeys, ledgerPath: concurrentPath, now }),
  ]);
  assert.equal(concurrent.filter(x => x.status === 'fulfilled').length, 2);
  assert.equal(concurrent.filter(x => x.status === 'fulfilled' && x.value.idempotent).length, 1);

  await assert.rejects(
    applyExecutionReceipt(start, { trustedKeys: {}, ledgerPath, now }),
    /not trusted/,
  );
  await assert.rejects(
    applyExecutionReceipt(start, { trustedKeys, now }),
    /durable execution ledgerPath/,
  );
  console.log('Runtime execution receipt tests passed.');
} finally {
  await fs.rm(directory, { recursive: true, force: true });
}
