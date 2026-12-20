import { createPublicKey, createHash } from 'node:crypto';
import { createProposal, approveProposal, dispatchApprovedProposal, completeProposal, DeviceCommandError } from '../core.mjs';
import { createPairingChallenge, hashPairingChallenge, verifyPairingProof } from '../security/pairing.mjs';

const base64Url = bytes => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
const randomToken = (length = 32) => base64Url(crypto.getRandomValues(new Uint8Array(length)));
const sha256 = async value => base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));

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
export function createDeviceCommandHandler({ auth, store, commandQueue, fortressSigningKey, fortressKeyId, clock = () => new Date().toISOString() }) {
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

    // Device proof-of-possession is public-facing but requires a one-time,
    // organisation/device-bound challenge and atomic consume-once storage.
    if (request.method === 'POST' && url.pathname === '/v1/pairing/complete') {
      if (typeof store.completePairing !== 'function') {
        return json({ error: 'PAIRING_STORE_NOT_CONFIGURED' }, 503);
      }
      try {
        const body = await readJson(request);
        if (typeof body.challengeId !== 'string' ||
            typeof body.challenge !== 'string' || typeof body.publicKeySpki !== 'string' ||
            typeof body.signature !== 'string' ||
            typeof store.getPairingChallenge !== 'function') return json({ error: 'INVALID_PAIRING_PROOF' }, 400);
        const challengeHash = await hashPairingChallenge(body.challenge);
        const challengeRecord = await store.getPairingChallenge(body.challengeId);
        if (!challengeRecord || challengeRecord.challengeHash !== challengeHash ||
            Date.parse(challengeRecord.expiresAt) <= Date.parse(clock()) || challengeRecord.consumedAt) {
          return json({ error: 'PAIRING_CHALLENGE_INVALID_OR_EXPIRED' }, 409);
        }
        if (!await verifyPairingProof({ challenge: body.challenge, publicKeySpki: body.publicKeySpki, signature: body.signature })) {
          return json({ error: 'PAIRING_PROOF_INVALID' }, 401);
        }
        const credential = randomToken(32);
        const credentialHash = await sha256(credential);
        const now = clock();
        const expiresAt = new Date(Date.parse(now) + 365 * 24 * 60 * 60 * 1000).toISOString();
        // One database transaction must consume the challenge, validate the
        // pending device, insert the credential, activate the paired-pending
        // state, and append the audit event. No partial pairing is acceptable.
        const paired = await store.completePairing({
          challengeId: body.challengeId, deviceId: challengeRecord.deviceId, challengeHash,
          publicKey: body.publicKeySpki,
          credential: {
            id: crypto.randomUUID().replaceAll('-', '_'),
            credentialHash, createdAt: now, expiresAt
          },
          now,
          auditEvent: {
            actorId: 'device:' + challengeRecord.deviceId,
            eventType: 'device.pairing_proof_verified',
            subjectId: challengeRecord.deviceId,
            details: { status: 'paired_pending_activation' },
            createdAt: now
          }
        });
        if (!paired) return json({ error: 'PAIRING_CHALLENGE_INVALID_OR_EXPIRED_OR_DEVICE_UNAVAILABLE' }, 409);
        // Credential is shown once. It is stored only as a hash.
        return json({ device: paired, deviceCredential: credential, credentialExpiresAt: expiresAt }, 201);
      } catch (error) {
        if (error?.status) return fail(error);
        return json({ error: 'PAIRING_FAILED', message: 'The device could not be paired.' }, 500);
      }
    }

    // Device completion is authenticated as the enrolled device, never as a human member.
    const commandPoll = request.method === 'GET' && url.pathname === '/v1/device/commands/next';
    const commandAck = request.method === 'POST'
      ? url.pathname.match(/^\/v1\/device\/commands\/([A-Za-z0-9_-]{8,128})\/ack$/)
      : null;
    if (commandPoll || commandAck) {
      if (typeof auth.authenticateDevice !== 'function') return json({ error: 'DEVICE_AUTH_NOT_CONFIGURED' }, 503);
      if (!commandQueue) return json({ error: 'DEVICE_QUEUE_NOT_CONFIGURED' }, 503);
      let deviceActor;
      try { deviceActor = await auth.authenticateDevice(request); }
      catch { return json({ error: 'DEVICE_UNAUTHENTICATED' }, 401); }
      if (!deviceActor?.deviceId || !deviceActor?.organisationId) return json({ error: 'DEVICE_UNAUTHENTICATED' }, 401);
      try {
        if (commandPoll) {
          const command = await commandQueue.claimNext({
            organisationId: deviceActor.organisationId,
            deviceId: deviceActor.deviceId,
            now: clock()
          });
          return command ? json({ command }) : json({ command: null });
        }
        const body = await readJson(request);
        const acknowledgement = await commandQueue.acknowledge({
          organisationId: deviceActor.organisationId,
          deviceId: deviceActor.deviceId,
          commandId: commandAck[1],
          outcome: body.outcome,
          summary: body.summary,
          now: clock()
        });
        if (!acknowledgement) return json({ error: 'COMMAND_NOT_IN_FLIGHT_OR_EXPIRED' }, 409);
        return json({ acknowledgement });
      } catch {
        return json({ error: 'DEVICE_COMMAND_QUEUE_FAILED' }, 500);
      }
    }

    const deviceCompletion = request.method === 'POST'
      ? url.pathname.match(/^\/v1\/proposals\/([A-Za-z0-9_-]{8,128})\/complete$/)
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
      if (request.method === 'GET' && url.pathname === '/v1/security/fortress/public-key') {
        if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
        if (!fortressSigningKey || typeof fortressKeyId !== 'string' || !/^[A-Za-z0-9._-]{1,80}$/.test(fortressKeyId)) return json({ error: 'FORTRESS_SIGNING_KEY_NOT_CONFIGURED' }, 503);
        try {
          const publicKey = createPublicKey(fortressSigningKey);
          if (publicKey.asymmetricKeyType !== 'rsa' || (publicKey.asymmetricKeyDetails?.modulusLength || 0) < 3072) return json({ error: 'FORTRESS_SIGNING_KEY_INVALID' }, 503);
          const spki = publicKey.export({ type: 'spki', format: 'der' });
          return json({ keyId: fortressKeyId, algorithm: 'RSA-PSS-SHA256', publicKeySpki: Buffer.from(spki).toString('base64url'), fingerprint: createHash('sha256').update(spki).digest('base64url') });
        } catch { return json({ error: 'FORTRESS_SIGNING_KEY_INVALID' }, 503); }
      }

      if (request.method === 'POST' && url.pathname === '/v1/devices/pairing-challenge') {
        if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
        if (typeof store.createPairingChallenge !== 'function') return json({ error: 'PAIRING_STORE_NOT_CONFIGURED' }, 503);
        const body = await readJson(request);
        const device = await store.getDevice(actor.organisationId, body.deviceId);
        if (!device || device.status !== 'pending_pairing') return json({ error: 'DEVICE_NOT_PENDING_PAIRING' }, 409);
        const issued = await createPairingChallenge({ deviceId: device.id, organisationId: actor.organisationId, now: Date.parse(clock()) });
        const challengeRecord = {
          id: crypto.randomUUID().replaceAll('-', '_'),
          deviceId: issued.deviceId, organisationId: issued.organisationId,
          challengeHash: issued.challengeHash, createdAt: issued.createdAt, expiresAt: issued.expiresAt
        };
        // Never persist the raw challenge; only its SHA-256 digest is stored.
        await store.createPairingChallenge(challengeRecord);
        await audit(actor, device.id, 'device.pairing_challenge_issued', challengeRecord.id, { expiresAt: issued.expiresAt });
        return json({ challengeId: challengeRecord.id, challenge: issued.challenge, expiresAt: issued.expiresAt }, 201);
      }

      const revokeMatch = request.method === 'POST'
        ? url.pathname.match(/^\/v1\/devices\/([A-Za-z0-9_-]{8,128})\/revoke$/)
        : null;
      if (revokeMatch) {
        if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
        if (typeof store.revokeDevice !== 'function') return json({ error: 'DEVICE_REVOCATION_NOT_CONFIGURED' }, 503);
        const revoked = await store.revokeDevice(actor.organisationId, revokeMatch[1], actor.memberId, clock());
        if (!revoked) return json({ error: 'DEVICE_NOT_FOUND_OR_ALREADY_REVOKED' }, 404);
        return json({ device: revoked });
      }

      if (request.method === 'POST' && url.pathname.match(/^\/v1\/devices\/[A-Za-z0-9_-]{8,128}\/activate$/)) {
        if (!['owner','admin'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
        if (typeof store.updateDevice !== 'function') return json({ error: 'DEVICE_STORE_NOT_CONFIGURED' }, 503);
        const deviceId = url.pathname.split('/')[3];
        const device = await store.getDevice(actor.organisationId, deviceId);
        if (!device || device.status !== 'paired_pending_activation') return json({ error: 'DEVICE_NOT_AWAITING_ACTIVATION' }, 409);
        const active = await store.updateDevice(actor.organisationId, deviceId, { ...device, status: 'active', activatedAt: clock() });
        await audit(actor, deviceId, 'device.activated', deviceId);
        return json({ device: active });
      }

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
          if (typeof commandQueue?.enqueueDeviceCommand !== 'function') return json({ error: 'DEVICE_QUEUE_NOT_CONFIGURED', message: 'Secure device command delivery is not configured.' }, 503);
          next = dispatchApprovedProposal(proposal, { deviceId: device.id, now: clock() });
          // The adapter must sign a short-lived, device-bound command envelope and
          // durably enqueue it before the proposal is marked dispatched.
          await commandQueue.enqueueDeviceCommand({ organisationId: actor.organisationId, device, proposal: next, now: clock() });
        } else {
          if (!['owner','admin','operator'].includes(actor.role)) return json({ error: 'FORBIDDEN' }, 403);
          const body = await readJson(request);
          next = completeProposal(proposal, { deviceId: device.id, outcome: body.outcome, summary: body.summary, now: clock() });
        }
        if (operation !== 'dispatch') await store.updateProposal(actor.organisationId, proposalId, next);
        if (operation !== 'dispatch') await audit(actor, device.id, 'action.' + operation, proposalId, { state: next.state });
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
