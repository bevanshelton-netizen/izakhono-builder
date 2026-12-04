import assert from 'node:assert/strict';
import { createNode01MailAdapter } from './node01-adapter.mjs';

const envelope = {
  schema: 'izakhono.nexus-mail.envelope/v1',
  messageId: 'msg-001',
  sender: 'bevan@izakhono.africa',
  recipients: ['ceo@izakhono.africa'],
  createdAt: '2026-12-04T07:00:00.000Z',
  payload: { encoding: 'opaque-ciphertext', data: 'ciphertext-placeholder' },
  cryptoProfile: 'test-profile'
};

function client(overrides = {}) {
  const calls = [];
  return {
    calls,
    identity: async () => ({
      logicalNodeId: 'NODE01',
      identityType: 'software-runtime',
      authenticated: true,
      principal: 'nexus-mail-service'
    }),
    publishInternalMail: async (input) => {
      calls.push(['publish', input]);
      return { accepted: true, receiptId: 'receipt-001' };
    },
    appendMailAudit: async (event) => {
      calls.push(['audit', event]);
      return { recorded: true };
    },
    ...overrides
  };
}

{
  const c = client();
  const adapter = createNode01MailAdapter(c);
  const result = await adapter.publishInternal({ envelope, audience: ['ceo@izakhono.africa'] });
  assert.equal(result.status, 'accepted-by-node01');
  assert.equal(c.calls.filter(([kind]) => kind === 'publish').length, 1);
  assert.equal(c.calls.filter(([kind]) => kind === 'audit').length, 1);
}
{
  const c = client({ identity: async () => ({ logicalNodeId: 'NODE01', identityType: 'software-runtime', authenticated: false, principal: 'x' }) });
  const adapter = createNode01MailAdapter(c);
  await assert.rejects(() => adapter.publishInternal({ envelope, audience: ['ceo@izakhono.africa'] }), /identity verification failed/);
  assert.equal(c.calls.length, 0);
}
{
  const c = client({ identity: async () => ({ logicalNodeId: 'some-host', identityType: 'machine', authenticated: true, principal: 'x' }) });
  const adapter = createNode01MailAdapter(c);
  await assert.rejects(() => adapter.publishInternal({ envelope, audience: ['ceo@izakhono.africa'] }), /identity verification failed/);
  assert.equal(c.calls.length, 0);
}
{
  const c = client();
  const adapter = createNode01MailAdapter(c);
  await assert.rejects(() => adapter.publishInternal({
    envelope: { ...envelope, payload: { encoding: 'plaintext', data: 'hello' } },
    audience: ['ceo@izakhono.africa']
  }), /Plaintext or empty message payload rejected/);
  assert.equal(c.calls.filter(([kind]) => kind === 'publish').length, 0);
}
{
  const c = client({ publishInternalMail: async () => ({ accepted: false }) });
  const adapter = createNode01MailAdapter(c);
  await assert.rejects(() => adapter.publishInternal({ envelope, audience: ['ceo@izakhono.africa'] }), /acceptance receipt/);
}
{
  const c = client({ appendMailAudit: async () => ({ recorded: false }) });
  const adapter = createNode01MailAdapter(c);
  await assert.rejects(() => adapter.publishInternal({ envelope, audience: ['ceo@izakhono.africa'] }), /audit acknowledgement/);
}

console.log('NEXUS NODE01 adapter contract tests passed.');
