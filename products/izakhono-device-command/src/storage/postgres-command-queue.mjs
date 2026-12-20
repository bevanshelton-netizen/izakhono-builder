import { createHash } from 'node:crypto';
import { createSignedCommandEnvelope } from '../security/command-envelope.mjs';

const json = value => JSON.stringify(value);
const sha256 = value => createHash('sha256').update(value).digest('base64url');
const mapCommand = row => row ? ({
  id: row.id,
  organisationId: row.organisation_id,
  deviceId: row.device_id,
  proposalId: row.proposal_id,
  envelope: row.envelope_json,
  status: row.status,
  deliveryAttempts: Number(row.delivery_attempts),
  leaseExpiresAt: row.lease_expires_at,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  acknowledgedAt: row.acknowledged_at,
  result: row.result_json
}) : null;

/**
 * PostgreSQL durable queue adapter. Supply a pg-compatible pool from NODE01.
 * Device polling is tenant/device scoped and uses SKIP LOCKED for concurrency.
 */
export class PostgresCommandQueue {
  constructor(pool, { leaseMs = 30_000, maxAttempts = 20, signingKey, keyId } = {}) {
    if (!pool?.connect) throw new TypeError('A pg-compatible pool is required.');
    if (!Number.isInteger(leaseMs) || leaseMs < 5_000 || leaseMs > 120_000) throw new TypeError('Invalid command lease.');
    this.pool = pool;
    this.leaseMs = leaseMs;
    this.maxAttempts = maxAttempts;
    this.signingKey = signingKey;
    this.keyId = keyId;
  }

  async enqueueDeviceCommand({ organisationId, device, proposal, now = new Date().toISOString() }) {
    if (!this.signingKey || !this.keyId) throw new Error('FORTRESS command signing is not configured.');
    const envelope = createSignedCommandEnvelope({
      proposal, organisationId, device, signingKey: this.signingKey,
      keyId: this.keyId, now: Date.parse(now)
    });
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO public.device_commands
         (id, organisation_id, device_id, proposal_id, envelope_json, status, created_at, expires_at)
         SELECT $1, $2, $3, $4, $5::jsonb, 'queued', $6, $7
          WHERE EXISTS (
            SELECT 1 FROM public.devices
             WHERE id = $3 AND organisation_id = $2 AND status = 'active'
          )
         RETURNING *`,
        [envelope.commandId, organisationId, device.id, proposal.id, json(envelope), now, envelope.expiresAt]
      );
      if (!inserted.rows[0]) throw new Error('Active device not found for command enqueue.');
      const expectedState = proposal.approvalRequired ? 'approved' : 'queued';
      const updated = await client.query(
        `UPDATE public.action_proposals
            SET state = 'dispatched', dispatched_at = $4
          WHERE organisation_id = $1 AND id = $2 AND device_id = $3 AND state = $5
          RETURNING id`,
        [organisationId, proposal.id, device.id, now, expectedState]
      );
      if (!updated.rows[0]) throw new Error('Proposal state changed; command dispatch was not committed.');
      await this.insertAudit(client, {
        organisationId, actorId: proposal.approvedBy || proposal.requestedBy,
        deviceId: device.id, eventType: 'action.dispatch',
        subjectId: proposal.id, details: { state: 'dispatched', commandId: envelope.commandId },
        createdAt: now
      });
      await client.query('COMMIT');
      return mapCommand(inserted.rows[0]);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async enqueue({ organisationId, deviceId, proposalId, envelope, now }) {
    if (!organisationId || !deviceId || !proposalId || !envelope?.commandId ||
        envelope.organisationId !== organisationId || envelope.deviceId !== deviceId ||
        envelope.proposalId !== proposalId) throw new Error('Command envelope scope mismatch.');
    const result = await this.pool.query(
      `INSERT INTO public.device_commands
       (id, organisation_id, device_id, proposal_id, envelope_json, status, created_at, expires_at)
       SELECT $1, $2, $3, $4, $5::jsonb, 'queued', $6, $7
        WHERE EXISTS (
          SELECT 1 FROM public.devices
           WHERE id = $3 AND organisation_id = $2 AND status = 'active'
        )
       RETURNING id, organisation_id, device_id, proposal_id, status, created_at, expires_at`,
      [envelope.commandId, organisationId, deviceId, proposalId, json(envelope), now, envelope.expiresAt]
    );
    if (!result.rows[0]) throw new Error('Active device not found for command enqueue.');
    return mapCommand(result.rows[0]);
  }

  async claimNext({ organisationId, deviceId, now = new Date().toISOString() }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const expired = await client.query(
        `UPDATE public.device_commands SET status = 'expired', lease_expires_at = NULL
          WHERE organisation_id = $1 AND device_id = $2
            AND status IN ('queued','in_flight') AND expires_at <= $3
          RETURNING id, proposal_id`,
        [organisationId, deviceId, now]
      );
      await this.failExpiredProposals(client, expired.rows, now);
      const exhausted = await client.query(
        `UPDATE public.device_commands SET status = 'expired', lease_expires_at = NULL
          WHERE organisation_id = $1 AND device_id = $2 AND status = 'in_flight'
            AND lease_expires_at <= $3 AND delivery_attempts >= $4
          RETURNING id, proposal_id`,
        [organisationId, deviceId, now, this.maxAttempts]
      );
      await this.failExpiredProposals(client, exhausted.rows, now);
      const claimed = await client.query(
        `WITH candidate AS (
           SELECT c.id
             FROM public.device_commands c
             JOIN public.devices d
               ON d.id = c.device_id AND d.organisation_id = c.organisation_id
            WHERE c.organisation_id = $1 AND c.device_id = $2
              AND d.status = 'active'
              AND c.expires_at > $3
              AND c.delivery_attempts < $4
              AND (c.status = 'queued' OR
                   (c.status = 'in_flight' AND c.lease_expires_at <= $3))
            ORDER BY c.created_at, c.id
            FOR UPDATE OF c SKIP LOCKED
            LIMIT 1
         )
         UPDATE public.device_commands c
            SET status = 'in_flight',
                delivery_attempts = c.delivery_attempts + 1,
                lease_expires_at = $3::timestamptz + ($5::text || ' milliseconds')::interval
           FROM candidate
          WHERE c.id = candidate.id
         RETURNING c.*`,
        [organisationId, deviceId, now, this.maxAttempts, this.leaseMs]
      );
      await client.query('COMMIT');
      return mapCommand(claimed.rows[0]);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async acknowledge({ organisationId, deviceId, commandId, outcome, summary, now }) {
    if (!['succeeded','failed','cancelled','user_declined'].includes(outcome) ||
        typeof summary !== 'string' || summary.length > 1000) throw new Error('Invalid command acknowledgement.');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query(
        `SELECT id, proposal_id FROM public.device_commands
          WHERE organisation_id = $1 AND device_id = $2 AND id = $3
            AND status = 'in_flight' AND expires_at > $4
          FOR UPDATE`,
        [organisationId, deviceId, commandId, now]
      );
      const command = selected.rows[0];
      if (!command) {
        await client.query('ROLLBACK');
        return null;
      }
      const resultJson = { outcome, summary };
      const proposal = await client.query(
        `UPDATE public.action_proposals
            SET state = $3, completed_at = $4, result_json = $5::jsonb
          WHERE organisation_id = $1 AND id = $2 AND state = 'dispatched'
          RETURNING id, device_id`,
        [organisationId, command.proposal_id, outcome, now, json(resultJson)]
      );
      if (!proposal.rows[0] || proposal.rows[0].device_id !== deviceId) {
        throw new Error('Dispatched proposal was not found for this device.');
      }
      await client.query(
        `UPDATE public.device_commands
            SET status = 'acknowledged', acknowledged_at = $4,
                result_json = $5::jsonb, lease_expires_at = NULL
          WHERE organisation_id = $1 AND device_id = $2 AND id = $3`,
        [organisationId, deviceId, commandId, now, json(resultJson)]
      );
      await this.insertAudit(client, {
        organisationId, actorId: 'device:' + deviceId, deviceId,
        eventType: 'action.complete', subjectId: command.proposal_id,
        details: { state: outcome, commandId }, createdAt: now
      });
      await client.query('COMMIT');
      return { id: commandId, proposalId: command.proposal_id, status: 'acknowledged', acknowledgedAt: now };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async insertAudit(client, event) {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [event.organisationId]);
    const previous = await client.query(
      `SELECT event_hash FROM public.audit_events
        WHERE organisation_id = $1 ORDER BY audit_sequence DESC LIMIT 1`,
      [event.organisationId]
    );
    const previousHash = previous.rows[0]?.event_hash ?? null;
    const canonical = json({
      organisationId: event.organisationId, actorId: event.actorId,
      deviceId: event.deviceId ?? null, eventType: event.eventType,
      subjectId: event.subjectId ?? null, details: event.details ?? {},
      createdAt: event.createdAt, previousHash
    });
    const eventHash = sha256(canonical);
    await client.query(
      `INSERT INTO public.audit_events
       (id, organisation_id, actor_id, device_id, event_type, subject_id,
        details_json, created_at, previous_hash, event_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)`,
      [`evt_${eventHash.slice(0,32)}`, event.organisationId, event.actorId,
       event.deviceId ?? null, event.eventType, event.subjectId ?? null,
       json(event.details), event.createdAt, previousHash, eventHash]
    );
  }

  async failExpiredProposals(client, commands, now) {
    for (const command of commands) {
      const updated = await client.query(
        `UPDATE public.action_proposals
            SET state = 'failed', completed_at = $2,
                result_json = $3::jsonb
          WHERE id = $1 AND state = 'dispatched'
          RETURNING organisation_id, device_id`,
        [command.proposal_id, now, json({ outcome: 'failed', summary: 'Command expired before device acknowledgement.' })]
      );
      const proposal = updated.rows[0];
      if (proposal) {
        await this.insertAudit(client, {
          organisationId: proposal.organisation_id,
          actorId: 'system:device-command-queue',
          deviceId: proposal.device_id,
          eventType: 'action.delivery_expired',
          subjectId: command.proposal_id,
          details: { commandId: command.id, state: 'failed' },
          createdAt: now
        });
      }
    }
  }

  async expireOld(now = new Date().toISOString()) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const expired = await client.query(
        `UPDATE public.device_commands
            SET status = 'expired', lease_expires_at = NULL
          WHERE status IN ('queued','in_flight') AND expires_at <= $1
          RETURNING id, proposal_id`,
        [now]
      );
      await this.failExpiredProposals(client, expired.rows, now);
      await client.query('COMMIT');
      return expired.rowCount || 0;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }
}
