import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPackage, createProposal, approveProposal, dispatchApprovedProposal, completeProposal, DeviceCommandError } from '../src/core.mjs';

const base = { id: 'proposal_0001', deviceId: 'device_0001', requestedBy: 'operator-a', reason: 'Remove an application confirmed as unnecessary.' };

test('protected Android and Samsung packages are always classified keep', () => {
  assert.equal(classifyPackage({ packageName: 'com.android.systemui', isSystem: true }).recommendation, 'keep');
  assert.throws(() => createProposal({ ...base, actionType: 'APP_UNINSTALL_USER', payload: { packageName: 'com.android.systemui' } }), e => e.code === 'PROTECTED_PACKAGE');
});

test('DEVICE COMMAND companion app is protected from self-disable', () => {
  assert.equal(classifyPackage({ packageName: 'africa.izakhono.devicecommand', isSystem: false }).recommendation, 'keep');
  assert.throws(() => createProposal({ ...base, actionType: 'APP_DISABLE', payload: { packageName: 'africa.izakhono.devicecommand', isSystem: false, managementProfile: 'personal_owner' } }), e => e.code === 'PROTECTED_PACKAGE');
});

test('unreviewed system apps cannot be directly disabled or uninstalled', () => {
  assert.throws(() => createProposal({ ...base, actionType: 'APP_DISABLE', payload: { packageName: 'com.vendor.preload', isSystem: true } }), e => e.code === 'SYSTEM_APP_REQUIRES_REVIEW');
});

test('personal owner can approve their own action; dispatch remains gated until approval', () => {
  const proposal = createProposal({ ...base, actionType: 'APP_UNINSTALL_USER', payload: { packageName: 'com.example.unused', isSystem: false } });
  assert.equal(proposal.state, 'pending_approval');
  assert.throws(() => dispatchApprovedProposal(proposal, { deviceId: base.deviceId }), e => e.code === 'APPROVAL_REQUIRED');
  const approved = approveProposal(proposal, { approverId: 'operator-a', ownerId: 'operator-a' });
  assert.equal(approved.state, 'approved');
  const dispatched = dispatchApprovedProposal(approved, { deviceId: base.deviceId });
  const done = completeProposal(dispatched, { deviceId: base.deviceId, outcome: 'user_declined', summary: 'The device user declined the uninstall prompt.' });
  assert.equal(done.state, 'user_declined');
});

test('commercial dual-control policy can require a separate approver', () => {
  const proposal = createProposal({ ...base, actionType: 'APP_UNINSTALL_USER', payload: { packageName: 'com.example.unused', isSystem: false } });
  assert.throws(() => approveProposal(proposal, { approverId: 'operator-a', ownerId: 'operator-a', requireDualControl: true }), e => e.code === 'DUAL_CONTROL_REQUIRED');
  assert.equal(approveProposal(proposal, { approverId: 'admin-b', ownerId: 'admin-b', requireDualControl: true }).state, 'approved');
});

test('unknown actions and malformed package names are rejected', () => {
  assert.throws(() => createProposal({ ...base, actionType: 'SHELL_EXEC', payload: {} }), DeviceCommandError);
  assert.throws(() => createProposal({ ...base, actionType: 'APP_UNINSTALL_USER', payload: { packageName: '../bad' } }), e => e.code === 'INVALID_PACKAGE');
});

test('read-only actions can be queued without destructive approval', () => {
  const proposal = createProposal({ ...base, actionType: 'INVENTORY_REFRESH', payload: {} });
  assert.equal(proposal.state, 'queued');
  assert.equal(dispatchApprovedProposal(proposal, { deviceId: base.deviceId }).state, 'dispatched');
});

test('disable and re-enable require owner profile, user app and explicit approval', () => {
  assert.throws(() => createProposal({ ...base, actionType: 'APP_DISABLE', payload: { packageName: 'com.example.app', isSystem: false, managementProfile: 'personal' } }), e => e.code === 'OWNER_PROFILE_REQUIRED');
  assert.throws(() => createProposal({ ...base, actionType: 'APP_DISABLE', payload: { packageName: 'com.example.app', isSystem: true, managementProfile: 'personal_owner' } }), e => e.code === 'SYSTEM_APP_REQUIRES_REVIEW');
  const disable = createProposal({ ...base, actionType: 'APP_DISABLE', payload: { packageName: 'com.example.app', isSystem: false, managementProfile: 'personal_owner' } });
  assert.equal(disable.state, 'pending_approval');
  const enable = createProposal({ ...base, actionType: 'APP_ENABLE', payload: { packageName: 'com.example.app', isSystem: false, managementProfile: 'personal_owner' } });
  assert.equal(enable.state, 'pending_approval');
});
