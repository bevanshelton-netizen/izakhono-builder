/**
 * NODE01 ↔ NEXUS MAIL adapter.
 * Contract-enforcing boundary only; no network client or credentials are created here.
 */
import { idempotencyKey } from './nexus-core.mjs';

function requireFunction(client, name) {
  if (!client || typeof client[name] !== 'function') {
    throw new Error(`NODE01 client is missing required method: ${name}`);
  }
}

export function createNode01MailAdapter(client) {
  requireFunction(client, 'identity');
  requireFunction(client, 'publishInternalMail');
  requireFunction(client, 'appendMailAudit');

  async function verifiedIdentity() {
    const identity = await client.identity();
    if (
      identity?.logicalNodeId !== 'NODE01' ||
      identity?.identityType !== 'software-runtime' ||
      identity?.authenticated !== true ||
      typeof identity?.principal !== 'string' ||
      identity.principal.trim().length === 0
    ) {
      throw new Error('NODE01 authenticated software identity verification failed');
    }
    return identity;
  }

  return Object.freeze({
    async publishInternal({ envelope, audience }) {
      const identity = await verifiedIdentity();
      if (!envelope || envelope.schema !== 'izakhono.nexus-mail.envelope/v1') {
        throw new Error('A valid NEXUS opaque-ciphertext envelope is required');
      }
      if (envelope.payload?.encoding !== 'opaque-ciphertext' || typeof envelope.payload?.data !== 'string' || !envelope.payload.data) {
        throw new Error('Plaintext or empty message payload rejected');
      }
      if (!Array.isArray(audience) || audience.length === 0) {
        throw new Error('An explicit internal audience is required');
      }

      const key = idempotencyKey(envelope);
      const auditBase = {
        eventType: 'nexus.internal-mail.publish',
        logicalNodeId: identity.logicalNodeId,
        principal: identity.principal,
        messageId: envelope.messageId,
        idempotencyKey: key
      };

      try {
        const result = await client.publishInternalMail({
          envelope,
          idempotencyKey: key,
          audience
        });
        if (result?.accepted !== true || typeof result.receiptId !== 'string' || !result.receiptId) {
          throw new Error('NODE01 did not return a valid acceptance receipt');
        }
        const audit = await client.appendMailAudit({
          ...auditBase,
          outcome: 'accepted',
          receiptId: result.receiptId
        });
        if (audit?.recorded !== true) throw new Error('NODE01 audit acknowledgement missing');
        return { status: 'accepted-by-node01', receiptId: result.receiptId, idempotencyKey: key };
      } catch (error) {
        // Best-effort rejection audit; never mask the original failure.
        try {
          await client.appendMailAudit({
            ...auditBase,
            outcome: 'rejected',
            reason: 'dispatch-or-audit-failure'
          });
        } catch {}
        throw error;
      }
    }
  });
}
