import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { PostgresCommandQueue } from '../src/storage/postgres-command-queue.mjs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const device = { id: 'device_12345678', organisationId: 'org_12345678', status: 'active' };
const proposal = {
  id: 'proposal_12345678', deviceId: device.id, actionType: 'APP_UNINSTALL_USER',
  payload: { packageName: 'com.example.unused', isSystem: false },
  state: 'dispatched', approvalRequired: true,
  approvedBy: 'member_12345678', approvedAt: '2026-12-20T10:00:00.000Z',
  requestedBy: 'member_87654321'
};

function fixture() {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), values });
      if (sql.includes('INSERT INTO public.device_commands')) return { rows: [{
        id: values[0], organisation_id: values[1], device_id: values[2],
        proposal_id: values[3], status: 'queued', created_at: values[5],
        expires_at: values[6], delivery_attempts: 0
      }] };
      if (sql.includes("UPDATE public.device_commands") && sql.includes("status = 'expired'")) return { rows: [{ id: 'command_12345678', proposal_id: proposal.id }], rowCount: 1 };
      if (sql.includes('SELECT id, proposal_id FROM public.device_commands')) return { rows: [{
        id: 'command_12345678', proposal_id: proposal.id
      }] };
      if (sql.includes('UPDATE public.action_proposals')) return { rows: [{ id: proposal.id, device_id: device.id, organisation_id: device.organisationId }] };
      if (sql.includes('SELECT event_hash')) return { rows: [] };
      return { rows: [] };
    },
    release() { calls.push({ sql: 'RELEASE', values: [] }); }
  };
  return { calls, pool: { async connect() { return client; } } };
}

test('signed command enqueue and proposal dispatch share one transaction', async () => {
  const f = fixture();
  const queue = new PostgresCommandQueue(f.pool, {
    signingKey: privateKey, keyId: 'fortress-command-v1'
  });
  const receipt = await queue.enqueueDeviceCommand({
    organisationId: device.organisationId, device, proposal,
    now: '2026-12-20T10:00:00.000Z'
  });
  assert.equal(receipt.status, 'queued');
  assert.ok(f.calls.some(call => call.sql === 'BEGIN'));
  assert.ok(f.calls.some(call => call.sql.includes('INSERT INTO public.device_commands')));
  assert.ok(f.calls.some(call => call.sql.includes("SET state = 'dispatched'")));
  assert.ok(f.calls.some(call => call.sql.includes('INSERT INTO public.audit_events')));
  assert.ok(f.calls.some(call => call.sql === 'COMMIT'));
  assert.equal(f.calls.at(-1).sql, 'RELEASE');
});

test('device acknowledgement atomically completes proposal and command', async () => {
  const f = fixture();
  const queue = new PostgresCommandQueue(f.pool, { signingKey: privateKey, keyId: 'fortress-command-v1' });
  const result = await queue.acknowledge({
    organisationId: device.organisationId, deviceId: device.id,
    commandId: 'command_12345678', outcome: 'user_declined',
    summary: 'Android confirmation was declined.',
    now: '2026-12-20T10:00:30.000Z'
  });
  assert.equal(result.status, 'acknowledged');
  assert.ok(f.calls.some(call => call.sql.includes("SET state = $3")));
  assert.ok(f.calls.some(call => call.sql.includes("SET status = 'acknowledged'")));
  assert.ok(f.calls.some(call => call.sql === 'COMMIT'));
});

test('expired commands fail their dispatched proposals and append audit records', async () => {
  const f = fixture();
  const queue = new PostgresCommandQueue(f.pool, { signingKey: privateKey, keyId: 'fortress-command-v1' });
  const count = await queue.expireOld('2026-12-20T10:10:00.000Z');
  assert.equal(count, 1);
  assert.ok(f.calls.some(call => call.sql.includes("SET state = 'failed'")));
  const audit = f.calls.find(call => call.sql.includes('INSERT INTO public.audit_events'));
  assert.equal(audit.values[4], 'action.delivery_expired');
  assert.ok(f.calls.some(call => call.sql === 'COMMIT'));
});
