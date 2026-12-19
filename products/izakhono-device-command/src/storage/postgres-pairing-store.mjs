import { createHash } from 'node:crypto';

/**
 * PostgreSQL pairing persistence adapter.
 *
 * Inject a pg-compatible Pool (or pool wrapper) exposing connect(), and pass
 * the authenticated service role's pool. This adapter does not create a pool,
 * read environment variables, or assume a particular hosting provider.
 *
 * The caller must apply migrations 0001 and 0002 and grant the service role
 * only the schema/table/function privileges required by its FORTRESS/RLS model.
 */
const sha256 = value => createHash('sha256').update(value).digest('base64url');
const json = value => JSON.stringify(value ?? {});

function mapDevice(row) {
  if (!row) return null;
  return {
    id: row.id,
    organisationId: row.organisation_id,
    ownerMemberId: row.owner_member_id,
    label: row.label,
    platform: row.platform,
    manufacturer: row.manufacturer,
    model: row.model,
    osVersion: row.os_version,
    appVersion: row.app_version,
    managementProfile: row.management_profile,
    status: row.status,
    pairedAt: row.paired_at,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at
  };
}

export class PostgresPairingStore {
  constructor(pool, { now = () => new Date() } = {}) {
    if (!pool || typeof pool.connect !== 'function') {
      throw new TypeError('A pg-compatible pool with connect() is required.');
    }
    this.pool = pool;
    this.now = now;
  }

  async getDevice(organisationId, deviceId) {
    const result = await this.pool.query(
      'SELECT * FROM public.devices WHERE organisation_id = $1 AND id = $2 LIMIT 1',
      [organisationId, deviceId]
    );
    return mapDevice(result.rows[0]);
  }

  async findDeviceCredentialByHash(credentialHash) {
    const result = await this.pool.query(
      `SELECT credential.organisation_id, credential.device_id,
              credential.public_key, credential.expires_at, credential.revoked_at,
              device.status AS device_status
         FROM public.device_credentials AS credential
         JOIN public.devices AS device
           ON device.id = credential.device_id
          AND device.organisation_id = credential.organisation_id
        WHERE credential.credential_hash = $1
        LIMIT 1`,
      [credentialHash]
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      organisationId: row.organisation_id,
      deviceId: row.device_id,
      publicKey: row.public_key,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      deviceStatus: row.device_status
    };
  }

  async consumeDeviceNonce({ organisationId, deviceId, nonce, expiresAt }) {
    const result = await this.pool.query(
      `INSERT INTO public.device_request_nonces
       (organisation_id, device_id, nonce, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (device_id, nonce) DO NOTHING
       RETURNING nonce`,
      [organisationId, deviceId, nonce, expiresAt]
    );
    return result.rowCount === 1;
  }

  async getPairingChallenge(challengeId) {
    const result = await this.pool.query(
      `SELECT id, organisation_id, device_id, challenge_hash, created_at, expires_at, consumed_at
         FROM public.pairing_challenges
        WHERE id = $1
        LIMIT 1`,
      [challengeId]
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      organisationId: row.organisation_id,
      deviceId: row.device_id,
      challengeHash: row.challenge_hash,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      consumedAt: row.consumed_at
    };
  }

  async createPairingChallenge(record) {
    await this.pool.query(
      `INSERT INTO public.pairing_challenges
       (id, organisation_id, device_id, challenge_hash, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [record.id, record.organisationId, record.deviceId, record.challengeHash,
       record.createdAt, record.expiresAt]
    );
    return record;
  }

  /**
   * All pairing writes occur in a single transaction. The function consumes
   * the challenge exactly once; row locks then bind the result to a pending
   * device in the same organisation. The credential secret is never accepted
   * here—only its digest and the public key are persisted.
   */
  async completePairing(input) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const consumed = await client.query(
        `SELECT * FROM izakhono_private.consume_pairing_challenge($1, $2, $3, $4)`,
        [input.challengeId, input.deviceId, input.challengeHash, input.now]
      );
      const challenge = consumed.rows[0];
      if (!challenge) {
        await client.query('ROLLBACK');
        return null;
      }

      const deviceResult = await client.query(
        `SELECT * FROM public.devices
          WHERE id = $1 AND organisation_id = $2
          FOR UPDATE`,
        [input.deviceId, challenge.organisation_id]
      );
      const device = deviceResult.rows[0];
      if (!device || device.status !== 'pending_pairing') {
        await client.query('ROLLBACK');
        return null;
      }

      await client.query(
        `INSERT INTO public.device_credentials
         (id, organisation_id, device_id, public_key, credential_hash, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [input.credential.id, challenge.organisation_id, device.id, input.publicKey,
         input.credential.credentialHash, input.credential.createdAt, input.credential.expiresAt]
      );

      const updated = await client.query(
        `UPDATE public.devices
            SET status = 'paired_pending_activation', paired_at = $3
          WHERE id = $1 AND organisation_id = $2 AND status = 'pending_pairing'
          RETURNING *`,
        [device.id, challenge.organisation_id, input.now]
      );
      if (!updated.rows[0]) {
        throw new Error('Device state changed during pairing transaction.');
      }

      await this.insertAudit(client, {
        organisationId: challenge.organisation_id,
        actorId: input.auditEvent.actorId,
        deviceId: device.id,
        eventType: input.auditEvent.eventType,
        subjectId: input.auditEvent.subjectId,
        details: input.auditEvent.details,
        createdAt: input.auditEvent.createdAt
      });

      await client.query('COMMIT');
      return mapDevice(updated.rows[0]);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async insertAudit(client, event) {
    // Serialize per organisation so concurrent appends cannot read the same
    // previous hash. The advisory lock is transaction-scoped.
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [event.organisationId]
    );
    const previous = await client.query(
      `SELECT event_hash FROM public.audit_events
        WHERE organisation_id = $1
        ORDER BY audit_sequence DESC
        LIMIT 1`,
      [event.organisationId]
    );
    const previousHash = previous.rows[0]?.event_hash ?? null;
    const canonical = json({
      organisationId: event.organisationId,
      actorId: event.actorId,
      deviceId: event.deviceId ?? null,
      eventType: event.eventType,
      subjectId: event.subjectId ?? null,
      details: event.details ?? {},
      createdAt: event.createdAt,
      previousHash
    });
    const eventHash = sha256(canonical);
    await client.query(
      `INSERT INTO public.audit_events
       (id, organisation_id, actor_id, device_id, event_type, subject_id,
        details_json, created_at, previous_hash, event_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)`,
      [`evt_${eventHash.slice(0, 32)}`, event.organisationId, event.actorId,
       event.deviceId ?? null, event.eventType, event.subjectId ?? null,
       json(event.details), event.createdAt, previousHash, eventHash]
    );
  }

  async revokeDevice(organisationId, deviceId, actorId, now) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        `UPDATE public.devices
            SET status = 'revoked', revoked_at = $3
          WHERE organisation_id = $1 AND id = $2 AND status <> 'revoked'
          RETURNING *`,
        [organisationId, deviceId, now]
      );
      if (!updated.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        `UPDATE public.device_credentials
            SET revoked_at = $3
          WHERE organisation_id = $1 AND device_id = $2 AND revoked_at IS NULL`,
        [organisationId, deviceId, now]
      );
      await this.insertAudit(client, {
        organisationId, actorId, deviceId,
        eventType: 'device.revoked',
        subjectId: deviceId,
        details: { status: 'revoked', credentialsRevoked: true },
        createdAt: now
      });
      await client.query('COMMIT');
      return mapDevice(updated.rows[0]);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }

  async appendAudit(event) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await this.insertAudit(client, event);
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
      throw error;
    } finally {
      client.release();
    }
  }
}

export { sha256 as hashAuditRecord };
