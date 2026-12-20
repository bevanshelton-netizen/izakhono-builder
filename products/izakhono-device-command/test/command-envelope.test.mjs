import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createProposal, approveProposal, dispatchApprovedProposal } from '../src/core.mjs';
import { createSignedCommandEnvelope, verifySignedCommandEnvelope } from '../src/security/command-envelope.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const device = { id: 'device_0001', organisationId: 'org_000001', status: 'active' };
const proposalBase = {
  id: 'proposal_0001', deviceId: device.id, requestedBy: 'member_0001',
  actionType: 'APP_UNINSTALL_USER', payload: { packageName: 'com.example.unused', isSystem: false },
  reason: 'Remove an application confirmed as unnecessary.'
};

function envelope(now = Date.parse('2026-12-19T10:00:00.000Z')) {
  const proposal = createProposal({ ...proposalBase, now: new Date(now).toISOString() });
  const approved = approveProposal(proposal, { approverId: 'member_0001', ownerId: 'member_0001' });
  const dispatched = dispatchApprovedProposal(approved, { deviceId: device.id, now: new Date(now).toISOString() });
  return createSignedCommandEnvelope({
    proposal: dispatched, organisationId: device.organisationId, device,
    signingKey: privateKey, keyId: 'fortress-command-v1', now
  });
}

test('signed envelope verifies for its intended tenant and device', () => {
  const value = envelope();
  assert.equal(verifySignedCommandEnvelope(value, {
    verificationKey: publicKey, expectedOrganisationId: device.organisationId,
    expectedDeviceId: device.id, now: Date.parse('2026-12-19T10:00:30.000Z')
  }), true);
});

test('altered payload and wrong device are rejected', () => {
  const value = envelope();
  const altered = { ...value, payload: { packageName: 'com.android.systemui', isSystem: false } };
  assert.equal(verifySignedCommandEnvelope(altered, {
    verificationKey: publicKey, expectedOrganisationId: device.organisationId,
    expectedDeviceId: device.id, now: Date.parse('2026-12-19T10:00:30.000Z')
  }), false);
  assert.equal(verifySignedCommandEnvelope(value, {
    verificationKey: publicKey, expectedOrganisationId: device.organisationId,
    expectedDeviceId: 'device_0002', now: Date.parse('2026-12-19T10:00:30.000Z')
  }), false);
});

test('expired envelopes are rejected', () => {
  const value = envelope();
  assert.equal(verifySignedCommandEnvelope(value, {
    verificationKey: publicKey, expectedOrganisationId: device.organisationId,
    expectedDeviceId: device.id, now: Date.parse('2026-12-19T10:05:00.000Z')
  }), false);
});

test('only dispatched proposals can be signed', () => {
  const proposal = createProposal({ ...proposalBase });
  assert.throws(() => createSignedCommandEnvelope({
    proposal, organisationId: device.organisationId, device,
    signingKey: privateKey, keyId: 'fortress-command-v1'
  }), /dispatched/);
});

test('invalid version and malformed nonce are rejected', () => {
  const value = envelope();
  const verifierOptions = {
    verificationKey: publicKey,
    expectedOrganisationId: device.organisationId,
    expectedDeviceId: device.id,
    now: Date.parse('2026-12-19T10:00:30.000Z')
  };
  assert.equal(verifySignedCommandEnvelope({ ...value, version: 2 }, verifierOptions), false);
  assert.equal(verifySignedCommandEnvelope({ ...value, nonce: 'bad' }, verifierOptions), false);
});

test('payload object key order does not alter the signed representation', () => {
  const value = envelope();
  const reordered = { ...value, payload: { isSystem: false, packageName: 'com.example.unused' } };
  assert.equal(verifySignedCommandEnvelope(reordered, {
    verificationKey: publicKey,
    expectedOrganisationId: device.organisationId,
    expectedDeviceId: device.id,
    now: Date.parse('2026-12-19T10:00:30.000Z')
  }), true);
});
