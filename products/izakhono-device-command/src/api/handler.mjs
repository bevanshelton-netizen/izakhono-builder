import { createProposal, approveProposal, dispatchApprovedProposal, completeProposal, DeviceCommandError } from '../src/core.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});
const fail = (error) => json({ error: error.code || 'INTERNAL_ERROR', message: error.message || 'Request failed.' }, error.status || 400);
const readJson = async (request) => {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 16384) throw Object.assign(new Error('Request body too large.'), { status: 413, code: 'BODY_TOO_LARGE' });
  try { return await request.json(); } catch { throw Object.assign(new Error('A valid JSON body is required.'), { status: 400, code: 'INVALID_JSON' }); }
};

/**
 * Framework-neutral control-plane handler.
 *
 * Required injected adapters:
 * auth.authenticate(request) -> { memberId, organisationId, role }
 * store.getDevice(orgId, deviceId)
 * store.listDevices(orgId)
 * store.createDevice(record)
 * store.createProposal(record)
 * store.getProposal(orgId, proposalId)
 * store.updateProposal(orgId, proposalId, next)
 * store.appendAudit(event)
 *
 * Authentication, tenant scope and persistence are deliberately injected:
 * this module never trusts organisation IDs or roles supplied by the client.
 */
export function createDeviceCommandHandler({ auth, store, clock = () => new Date().toISOString() }) {
  if (!auth?.authenticate || !store) throw new Error('Authenticated identity and storage adapters are required.');

  async function audit(actor, deviceId, eventType, subjectId, details = {}) {
    await store.appendAudit({
      organisationId: actor.organisationId, actorId: actor.memberId,
      deviceId, eventType, subjectId, details, createdAt: clock()
    });
  }

  return async function handle(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') return json({ service: 'izakhono-device-command', status: 'ok', version: '0.1.0' });

    // Device completion is authenticated as the enrolled device, never as a human member.
    const deviceCompletion = request.method === 'POST'
      ? url.pathname.match(/^\\/v1\\/proposals\\/([A-Za-z0-9_-]{8,128})\\/complete$/)
      : null;
    if (deviceCompletion) {
      if (typeof auth.authenticateDevice !== 'function') return json({ error: 'DEVICE_AUTH_NOT_CONFIGURED', message: 'Device credential verification is not configured.' }, 503);
      let deviceActor;
      try { deviceActor = await auth.authenticateDevice(request); }
      catch { return json({ error: 'DEVICE_UNAUTHENTICATED' }, 401); }
      if (!deviceActor?.deviceId || !deviceActor?.organisationId) return json({ error: 'DEVICE_UNAUTHENTICATED' }, 401);
      try {
        const proposal = await store.getProposal(deviceActor.organisationId, deviceCompletion[1]);
        if (!proposal || proposal.deviceId !== deviceActor.deviceId) return json({ error: 'PROPOSAL_NOT_FOUND' }, 404);
        const device = await store.getDevice(deviceActor.organisationId, deviceActor.deviceId);
        if (!device || device.status !== 'active') return json({ error: 'DEVICE_NOT_ACTIVE' }, 409);
        const body = await readJson(request);
        const next = completeProposal(proposal, { deviceId: deviceActor.deviceId, outcome: body.outcome, summary: body.summary, now: clock() });
        await store.updateProposal(deviceActor.organisationId, deviceCompletion[1], next);
        await store.appendAudit({
          organisationId: deviceActor.organisationId, actorId: 'device:' + deviceActor.deviceId,
          deviceId: deviceActor.deviceId, eventType: 'action.complete', subjectId: proposal.id,
          details: { state: next.state }, createdAt: clock()
        });
        return json({ proposal: next });
      } catch (error) {
        if (error instanceof DeviceCommandError) return fail(error);
        return json({ error: 'INTERNAL_ERROR', message: 'The device result could not be recorded.' }, 500);
      }
    }

    let actor;
    try { actor = await auth.authenticate(request); }
    catch { return json({ error: 'UNAUTHENTICATED', message: 'Sign-in is required.' }, 401); }
    if (!actor?.memberId || !actor?.organisationId || !['owner','admin','operator','viewer'].includes(actor.role)) {
      return json({ error: 'UNAUTHENTICATED', message: 'A valid active organisation identity is required.' }, 401);
    }

    try {
      if (request.method === 'GET' && url.pathname === '/v1/devices') {
        if (actor.role === 'viewer' || actor.role === 'operator' || actor.role === 'admin' || actor.role === 'owner') {
          return json({ devices: await store.listDevices(actor.organisationId) });
        }
      }

      if (request.method === 'GET' && url.pathname === '/v1/proposals') {
        if (typeof store.listProposals !== 'function') return json({ error: 'APPROVAL_STORE_NOT_CONFIGURED' }, 503);
        const state = url.searchParams.get('state') || 'pending_approval';
        if (!['pending_approval','approved','dispatched','succeeded','failed','cancelled','user_declined','queued'].includes(state)) return json({ error: 'INVALID_STATE_FILTER' }, 400);
        return json({ proposals: await store.listProposals(actor.organisationId, state) });
      }

      if (request.method === 'POST' && url.pathname === '/v1/devices') {
        if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
        const body = await readJson(request);
        if (typeof body.label !== 'string' || body.label.trim().length < 1 || body.label.length > 120) return json({ error: 'INVALID_LABEL' }, 400);
        const device = await store.createDevice({
          organisationId: actor.organisationId, ownerMemberId: actor.memberId,
          label: body.label.trim(), platform: 'android',
          managementProfile: body.managementProfile === 'corporate_managed' ? 'corporate_managed' : 'personal',
          status: 'pending_pairing', createdAt: clock()
        });
        await audit(actor, device.id, 'device.registration_requested', device.id);
        return json({ device }, 201);
      }

      const proposalMatch = url.pathname.match(/^\/v1\/proposals\/([A-Za-z0-9_-]{8,128})\/(approve|dispatch|complete)$/);
      if (request.method === 'POST' && url.pathname === '/v1/proposals') {
        if (!['owner','admin','operator'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
        const body = await readJson(request);
        const device = await store.getDevice(actor.organisationId, body.deviceId);
        if (!device || device.status !== 'active') return json({ error: 'DEVICE_NOT_ACTIVE' }, 409);
        const proposal = createProposal({
          id: crypto.randomUUID().replaceAll('-', '_'), deviceId: device.id, actionType: body.actionType,
          payload: { ...(body.payload || {}), managementProfile: device.managementProfile }, requestedBy: actor.memberId,
          reason: body.reason, now: clock()
        });
        await store.createProposal({ ...proposal, organisationId: actor.organisationId });
        await audit(actor, device.id, 'action.proposed', proposal.id, { actionType: proposal.actionType, risk: proposal.risk });
        return json({ proposal }, 201);
      }

      if (request.method === 'POST' && proposalMatch) {
        const [, proposalId, operation] = proposalMatch;
        const proposal = await store.getProposal(actor.organisationId, proposalId);
        if (!proposal) return json({ error: 'PROPOSAL_NOT_FOUND' }, 404);
        const device = await store.getDevice(actor.organisationId, proposal.deviceId);
        if (!device || device.status !== 'active') return json({ error: 'DEVICE_NOT_ACTIVE' }, 409);

        let next;
        if (operation === 'approve') {
          if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
          next = approveProposal(proposal, {
            approverId: actor.memberId, ownerId: device.ownerMemberId,
            requireDualControl: device.managementProfile === 'corporate_managed', now: clock()
          });
        } else if (operation === 'dispatch') {
          if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
          if (typeof store.enqueueDeviceCommand !== 'function') return json({ error: 'DEVICE_QUEUE_NOT_CONFIGURED', message: 'Secure device command delivery is not configured.' }, 503);
          next = dispatchApprovedProposal(proposal, { deviceId: device.id, now: clock() });
          // The adapter must sign a short-lived, device-bound command envelope and
          // durably enqueue it before the proposal is marked dispatched.
          await store.enqueueDeviceCommand({ organisationId: actor.organisationId, deviceId: device.id, proposal: next });
        } else {
          if (!['owner','admin','operator'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
          const body = await readJson(request);
          next = completeProposal(proposal, { deviceId: device.id, outcome: body.outcome, summary: body.summary, now: clock() });
        }
        await store.updateProposal(actor.organisationId, proposalId, next);
        await audit(actor, device.id, 'action.' + operation, proposalId, { state: next.state });
        return json({ proposal: next });
      }

      return json({ error: 'NOT_FOUND' }, 404);
    } catch (error) {
      if (error instanceof DeviceCommandError) return fail(error);
      if (error?.status) return fail(error);
      return json({ error: 'INTERNAL_ERROR', message: 'The request could not be completed.' }, 500);
    }
  };
}
