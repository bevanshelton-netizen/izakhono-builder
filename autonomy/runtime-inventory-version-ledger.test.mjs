import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { acceptInventoryVersion } from './runtime-inventory-version-ledger.mjs';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'izakhono-inventory-ledger-'));
const ledgerPath = path.join(directory, 'inventory-versions.json');
try {
  const snapshot = { inventoryId: 'owned-inventory', version: 4, bindings: [{ bindingId: 'b1' }] };
  const first = await acceptInventoryVersion(snapshot, { ledgerPath, now: Date.parse('2027-01-02T15:00:00.000Z') });
  assert.equal(first.accepted, true);
  assert.equal(first.version, 4);

  await assert.rejects(
    acceptInventoryVersion(snapshot, { ledgerPath }),
    /replay detected/,
  );
  await assert.rejects(
    acceptInventoryVersion({ ...snapshot, version: 3 }, { ledgerPath }),
    /rollback or conflicting replay/,
  );

  const newer = await acceptInventoryVersion({ ...snapshot, version: 5 }, { ledgerPath });
  assert.equal(newer.version, 5);

  const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
  assert.equal(ledger.entries['owned-inventory'].version, 5);
  assert.match(ledger.entries['owned-inventory'].digest, /^[a-f0-9]{64}$/);

  await fs.writeFile(ledgerPath, JSON.stringify({ schema: 'wrong', entries: {} }));
  await assert.rejects(
    acceptInventoryVersion({ ...snapshot, version: 6 }, { ledgerPath }),
    /malformed/,
  );

  const concurrentPath = path.join(directory, 'concurrent.json');
  const concurrentSnapshot = { inventoryId: 'concurrent-inventory', version: 1, bindings: [] };
  const outcomes = await Promise.allSettled([
    acceptInventoryVersion(concurrentSnapshot, { ledgerPath: concurrentPath }),
    acceptInventoryVersion(concurrentSnapshot, { ledgerPath: concurrentPath }),
  ]);
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter(x => x.status === 'rejected' && /replay detected/.test(x.reason.message)).length, 1);

  await assert.rejects(
    acceptInventoryVersion({ inventoryId: 'x', version: 0 }, { ledgerPath }),
    /positive safe integer/,
  );
  await assert.rejects(
    acceptInventoryVersion({ inventoryId: 'x', version: 1 }, {}),
    /durable ledgerPath/,
  );
  console.log('Runtime inventory version ledger tests passed.');
} finally {
  await fs.rm(directory, { recursive: true, force: true });
}
