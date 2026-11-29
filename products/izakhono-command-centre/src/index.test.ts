import assert from 'node:assert/strict';
import {
  buildCommandCentreSnapshot,
  canCloseProject,
  transitionIncident,
  validateSoftwareNodeBinding,
  type IncidentRecord,
} from './index.js';

const binding = {
  logicalNodeId: 'NODE01',
  identityType: 'software-runtime',
  runtimeHost: 'runtime-host-01',
  runtimeHostIsSeparate: true,
} as const;
validateSoftwareNodeBinding(binding);
assert.throws(() => validateSoftwareNodeBinding({ ...binding, runtimeHost: 'NODE01' }), /execution-environment locator/);

const incomplete = canCloseProject({
  scopeAccepted: true,
  requiredInspectionsPassed: true,
  requiredTestsPassed: false,
  blockingDefectsResolved: true,
  complianceEvidenceRecorded: true,
  handoverComplete: true,
  independentVerificationComplete: true,
  ownerApprovalRecorded: true,
});
assert.equal(incomplete.allowed, false);
assert.deepEqual(incomplete.missing, ['requiredTestsPassed']);

const complete = canCloseProject({
  scopeAccepted: true,
  requiredInspectionsPassed: true,
  requiredTestsPassed: true,
  blockingDefectsResolved: true,
  complianceEvidenceRecorded: true,
  handoverComplete: true,
  independentVerificationComplete: true,
  ownerApprovalRecorded: true,
});
assert.equal(complete.allowed, true);

let incident: IncidentRecord = {
  id: 'INC-1',
  projectId: 'PRJ-1',
  title: 'Monitoring heartbeat lost',
  severity: 'P1',
  status: 'DETECTED',
  detectedAt: '2026-11-29T12:00:00.000Z',
  history: [],
};
incident = transitionIncident(incident, 'CLASSIFIED', 'supervisor', '2026-11-29T12:00:01.000Z');
incident = transitionIncident(incident, 'ASSIGNED', 'supervisor', '2026-11-29T12:00:02.000Z');
incident.assignedTo = 'infrastructure-specialist';
incident = transitionIncident(incident, 'ACKNOWLEDGED', 'infrastructure-specialist', '2026-11-29T12:00:03.000Z');
incident = transitionIncident(incident, 'INVESTIGATING', 'infrastructure-specialist', '2026-11-29T12:00:04.000Z');
incident = transitionIncident(incident, 'AWAITING_APPROVAL', 'infrastructure-specialist', '2026-11-29T12:00:05.000Z');
assert.throws(
  () => transitionIncident(incident, 'RESOLVED', 'supervisor', '2026-11-29T12:00:06.000Z', { resolution: 'Restarted service' }),
  /human approval/,
);
incident = transitionIncident(incident, 'RESOLVED', 'supervisor', '2026-11-29T12:00:07.000Z', {
  approvalId: 'APR-1',
  resolution: 'Service recovered after approved restart',
});
incident = transitionIncident(incident, 'VERIFYING', 'qa-specialist', '2026-11-29T12:00:08.000Z');
assert.throws(
  () => transitionIncident(incident, 'CLOSED', 'qa-specialist', '2026-11-29T12:00:09.000Z'),
  /Verified evidence/,
);
incident = transitionIncident(incident, 'CLOSED', 'qa-specialist', '2026-11-29T12:00:10.000Z', {
  verificationEvidence: ['heartbeat-restored', 'health-check-passed'],
});
assert.equal(incident.status, 'CLOSED');
assert.equal(incident.history.length, 9);

const snapshot = buildCommandCentreSnapshot(
  [{ id: 'PRJ-1', name: 'Host monitoring', kind: 'HOSTING_INFRASTRUCTURE', status: 'IN_PROGRESS', ownerId: 'owner', accountableSupervisorId: 'chief', createdAt: '2026-11-29T11:00:00.000Z' }],
  [incident],
  [],
  '2026-11-29T12:01:00.000Z',
);
assert.equal(snapshot.projects.active, 1);
assert.equal(snapshot.incidents.open, 0);

console.log('IZAKHONO Command Centre domain tests: PASS');
