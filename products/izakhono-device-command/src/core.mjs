export const PRODUCT = 'IZAKHONO DEVICE COMMAND';
export const VERSION = '0.1.0';

export const ACTIONS = Object.freeze({
  INVENTORY_REFRESH: { risk: 'read-only', approval: false },
  HEALTH_CHECK: { risk: 'read-only', approval: false },
  APP_UNINSTALL_USER: { risk: 'destructive', approval: true },
  APP_DISABLE: { risk: 'disruptive', approval: true },
  APP_ENABLE: { risk: 'recovery', approval: true },
  APP_OPEN_UNINSTALL_SCREEN: { risk: 'user-mediated', approval: true }
});

export const PROTECTED_PACKAGES = new Set([
  'android','com.android.settings','com.android.systemui',
  'com.android.permissioncontroller','com.android.packageinstaller',
  'com.android.providers.settings','com.android.providers.telephony',
  'com.android.phone','com.google.android.gms','com.google.android.gsf',
  'com.android.vending','com.samsung.android.knox.containercore',
  'com.samsung.android.knox.kpu','com.samsung.android.fmm',
  'com.sec.android.app.launcher','africa.izakhono.devicecommand'
]);

const PACKAGE_ID = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/;
const ID = /^[A-Za-z0-9_-]{8,128}$/;

export class DeviceCommandError extends Error {
  constructor(code, message) { super(message); this.name = 'DeviceCommandError'; this.code = code; }
}

export function classifyPackage(app) {
  if (!app || typeof app.packageName !== 'string' || !PACKAGE_ID.test(app.packageName)) throw new DeviceCommandError('INVALID_PACKAGE', 'A valid Android package name is required.');
  if (PROTECTED_PACKAGES.has(app.packageName)) return { classification: 'protected', recommendation: 'keep', reason: 'Protected Android, Google or Samsung system component.' };
  if (app.isSystem === false) return { classification: 'user-installed', recommendation: 'review', reason: 'User-installed application; confirm whether it is still needed.' };
  if (app.isUpdatedSystemApp === true) return { classification: 'updated-system', recommendation: 'review', reason: 'Updated system application; removing updates may affect device behaviour.' };
  return { classification: 'system-review', recommendation: 'review', reason: 'System application; no automatic removal recommendation is made.' };
}

export function createProposal({ id, deviceId, actionType, payload = {}, requestedBy, reason, now = new Date().toISOString() }) {
  if (!ID.test(String(id)) || !ID.test(String(deviceId))) throw new DeviceCommandError('INVALID_ID', 'A valid proposal and device ID are required.');
  if (!Object.hasOwn(ACTIONS, actionType)) throw new DeviceCommandError('ACTION_NOT_ALLOWED', 'This operation is not in the approved action catalogue.');
  if (!requestedBy || typeof requestedBy !== 'string') throw new DeviceCommandError('IDENTITY_REQUIRED', 'An authenticated requester is required.');
  if (typeof reason !== 'string' || reason.trim().length < 8 || reason.length > 500) throw new DeviceCommandError('REASON_REQUIRED', 'Provide a reason between 8 and 500 characters.');
  if (['APP_UNINSTALL_USER','APP_DISABLE','APP_ENABLE','APP_OPEN_UNINSTALL_SCREEN'].includes(actionType)) {
    const packageName = payload.packageName;
    if (typeof packageName !== 'string' || !PACKAGE_ID.test(packageName)) throw new DeviceCommandError('INVALID_PACKAGE', 'A valid package name is required.');
    if (PROTECTED_PACKAGES.has(packageName)) throw new DeviceCommandError('PROTECTED_PACKAGE', 'This package is protected and cannot be targeted.');
    if (payload.isSystem === true && actionType !== 'APP_OPEN_UNINSTALL_SCREEN') throw new DeviceCommandError('SYSTEM_APP_REQUIRES_REVIEW', 'Direct changes to system applications are blocked. Use a user-mediated review flow.');
  }
  if (['APP_DISABLE','APP_ENABLE'].includes(actionType)) {
    if (payload.isSystem === true) throw new DeviceCommandError('SYSTEM_APP_REQUIRES_REVIEW', 'System applications cannot be changed by this initial package-management release.');
    if (!['personal_owner','corporate_managed'].includes(payload.managementProfile)) throw new DeviceCommandError('OWNER_PROFILE_REQUIRED', 'Package state changes require an explicitly identified personal owner or corporate-managed profile.');
  }
  const policy = ACTIONS[actionType];
  return Object.freeze({
    id, deviceId, actionType, payload: structuredClone(payload), reason: reason.trim(),
    requestedBy, state: policy.approval ? 'pending_approval' : 'queued',
    risk: policy.risk, approvalRequired: policy.approval,
    createdAt: now, approvedBy: null, approvedAt: null, dispatchedAt: null,
    completedAt: null, result: null
  });
}

export function approveProposal(proposal, { approverId, ownerId, requireDualControl = false, now = new Date().toISOString() }) {
  if (!proposal || proposal.state !== 'pending_approval') throw new DeviceCommandError('NOT_PENDING', 'Only pending proposals can be approved.');
  if (!approverId || approverId !== ownerId) throw new DeviceCommandError('OWNER_APPROVAL_REQUIRED', 'Only the device owner or authorised organisation administrator may approve this action.');
  if (requireDualControl && proposal.requestedBy === approverId) throw new DeviceCommandError('DUAL_CONTROL_REQUIRED', 'This organisation policy requires a different approver from the requester.');
  return Object.freeze({ ...proposal, state: 'approved', approvedBy: approverId, approvedAt: now });
}

export function dispatchApprovedProposal(proposal, { deviceId, now = new Date().toISOString() }) {
  if (!proposal || proposal.deviceId !== deviceId) throw new DeviceCommandError('DEVICE_MISMATCH', 'The action does not belong to this device.');
  if (proposal.approvalRequired && proposal.state !== 'approved') throw new DeviceCommandError('APPROVAL_REQUIRED', 'The action has not received owner approval.');
  if (!proposal.approvalRequired && proposal.state !== 'queued') throw new DeviceCommandError('NOT_QUEUED', 'The action is not queued.');
  return Object.freeze({ ...proposal, state: 'dispatched', dispatchedAt: now });
}

export function completeProposal(proposal, { deviceId, outcome, summary, now = new Date().toISOString() }) {
  if (!proposal || proposal.deviceId !== deviceId || proposal.state !== 'dispatched') throw new DeviceCommandError('NOT_DISPATCHED', 'Only a dispatched action for this device can be completed.');
  if (!['succeeded','failed','cancelled','user_declined'].includes(outcome)) throw new DeviceCommandError('INVALID_OUTCOME', 'Unsupported action outcome.');
  if (typeof summary !== 'string' || summary.length > 1000) throw new DeviceCommandError('INVALID_RESULT', 'A result summary of at most 1,000 characters is required.');
  return Object.freeze({ ...proposal, state: outcome, completedAt: now, result: { outcome, summary } });
}

export function createAuditEvent({ actorId, deviceId, eventType, subjectId = null, details = {}, now = new Date().toISOString() }) {
  if (!actorId || !deviceId || !eventType) throw new DeviceCommandError('AUDIT_FIELDS_REQUIRED', 'Actor, device and event type are required for audit records.');
  return Object.freeze({ actorId, deviceId, eventType, subjectId, details: structuredClone(details), createdAt: now });
}
