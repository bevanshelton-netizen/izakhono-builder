const json = value => JSON.stringify(value);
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
  constructor(pool, { leaseMs = 30_000, maxAttempts = 20 } = {}) {
    if (!pool?.connect) throw new TypeError('A pg-compatible pool is required.');
    if (!Number.isInteger(leaseMs) || leaseMs < 5_000 || leaseMs > 120_000) throw new TypeError('Invalid command lease.');
    this.pool = pool;
    this.leaseMs = leaseMs;
    this.maxAttempts = maxAttempts;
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
      await client.query(
        `UPDATE public.device_commands SET status = 'expired'
          WHERE organisation_id = $1 AND device_id = $2
            AND status IN ('queued','in_flight') AND expires_at <= $3`,
        [organisationId, deviceId, now]
      );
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
    const result = await this.pool.query(
      `UPDATE public.device_commands
          SET status = 'acknowledged', acknowledged_at = $5,
              result_json = $6::jsonb, lease_expires_at = NULL
        WHERE organisation_id = $1 AND device_id = $2 AND id = $3
          AND status = 'in_flight' AND expires_at > $5
        RETURNING id, proposal_id, status, acknowledged_at`,
      [organisationId, deviceId, commandId, outcome, now, json({ outcome, summary })]
    );
    return result.rows[0] || null;
  }

  async expireOld(now = new Date().toISOString()) {
    const result = await this.pool.query(
      `UPDATE public.device_commands SET status = 'expired', lease_expires_at = NULL
        WHERE status IN ('queued','in_flight') AND expires_at <= $1
        RETURNING id`,
      [now]
    );
    return result.rowCount || 0;
  }
}
