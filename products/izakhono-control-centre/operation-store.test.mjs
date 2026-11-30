import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createOperationStore } from './operation-store.mjs';

const root = await mkdtemp(path.join(tmpdir(),'izakhono-ops-'));
const filePath = path.join(root,'operations.json');
const now = new Date().toISOString();
const later = new Date(Date.now()+60_000).toISOString();
const request = {
  operationId:'op_store12345678',
  idempotencyKey:'store-idem-1',
  action:'service.restart',
  environment:'test',
  productId:'izakhono-host',
  logicalNodeId:'NODE01',
  requestedBy:'owner-session',
  parameters:{service:'web'},
  createdAt:now,
  expiresAt:later
};
try {
  const store = createOperationStore({filePath});
  const created = await store.createDraft(request);
  assert.equal(created.ok,true);
  assert.equal(created.created,true);
  assert.equal(created.operation.state,'DRAFT');
  assert.equal((await store.createDraft(request)).created,false);
  assert.equal((await store.createDraft({...request,parameters:{service:'database'}})).error,'idempotency_key_conflict');
  assert.equal((await store.transition(request.operationId,'POLICY_CHECK')).ok,true);
  assert.equal((await store.transition(request.operationId,'AWAITING_APPROVAL')).ok,true);
  assert.equal((await store.transition(request.operationId,'READY',{
    policyDecision:'ALLOW',
    policyReference:'policy-decision-1',
    approvalReference:'approval-record-1',
    approvedBy:'independent-approver'
  })).ok,true);
  assert.equal((await store.transition(request.operationId,'RUNNING')).ok,true);
  const reopened = createOperationStore({filePath});
  const restored = await reopened.get(request.operationId);
  assert.equal(restored.state,'RUNNING');
  assert.equal(restored.policyReference,'policy-decision-1');
  assert.equal(restored.approvalReference,'approval-record-1');
  assert.equal(restored.approvedBy,'independent-approver');
  assert.equal((await reopened.listEvents(request.operationId)).length,5);
  const persisted = JSON.parse(await readFile(filePath,'utf8'));
  assert.equal(persisted.schemaVersion,'1.0');
  const readyEvent = persisted.events.find(event=>event.to==='READY');
  assert.equal(readyEvent.policyReference,'policy-decision-1');
  assert.equal(readyEvent.approvalReference,'approval-record-1');
  assert.equal(readyEvent.approvedBy,'independent-approver');
  assert.equal((await reopened.transition(request.operationId,'DRAFT')).error,'transition_denied');
  console.log('IZAKHONO Control Centre durable operation-store tests: PASS');
} finally {
  await rm(root,{recursive:true,force:true});
}
