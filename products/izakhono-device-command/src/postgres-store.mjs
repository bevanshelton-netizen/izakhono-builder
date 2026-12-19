import { createHash, randomUUID } from 'node:crypto';

const ID = /^[A-Za-z0-9_-]{8,128}$/;
const HASH = /^[A-Za-z0-9_-]{43,64}$/;

function requireText(value, code, max = 512) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(code);
  return value;
}

function auditDigest(event, previousHash) {
  const canonical = JSON.stringify({
    organisationId: event.organisationId,
    actorId: event.actorId,
    deviceId: event.deviceId ?? null,
    eventType: event.eventType,
    subjectId: event.subjectId ?? null,
    details: event.details ?? {},
    createdAt: event.createdAt,
    previousHash: previousHash ?? null
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * PostgreSQL persistence for DEVICE COMMAND enrolment and pairing.
 * A pg-compatible Pool is injected; this module never owns credentials or
 * opens network connections itself. Every query carries organisation scope.
 */
export function createDeviceCommandPostgresStore({ pool }) {
  if (!pool || typeof pool.connect !== 'function') throw new Error('DEVICE_COMMAND_POSTGRES_POOL_REQUIRED');

  async function transaction(operation) {
    const client = await pool.connect();
    let open = false;
    try {
      await client.query('BEGIN');
      open = true;
      const result = await operation(client);
      await client.query('COMMIT');
      open = false;
      return result;
    } catch (error) {
      if (open) {
        try { await client.query('ROLLBACK'); } catch {}
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async function appendAuditInTransaction(client, event) {
    const organisationId = requireText(event.organisationId, 'AUDIT_ORGANISATION_REQUIRED', 128);
    const actorId = requireText(event.actorId, 'AUDIT_ACTOR_REQUIRED', 128);
    const eventType = requireText(event.eventType, 'AUDIT_EVENT_TYPE_REQUIRED', 100);
    const createdAt = requireText(event.createdAt, 'AUDIT_TIMESTAMP_REQUIRED', 64);
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [organisationId]);
    const previous = await client.query(
      'SELECT event_hash FROM audit_events WHERE organisation_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1',
      [organisationId]
    );
    const previousHash = previous.rows[0]?.event_hash ?? null;
    const details = event.details ?? {};
    const eventHash = auditDigest({ ...event, organisationId, actorId, eventType, createdAt, details }, previousHash);
    await client.query(
      `INSERT INTO audit_events
        (id, organisation_id, actor_id, device_id, event_type, subject_id, details_json, created_at, previous_hash, event_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::timestamptz,$9,$10)`,
      [randomUUID().replaceAll('-', '_'), organisationId, actorId, event.deviceId ?? null,
        eventType, event.subjectId ?? null, JSON.stringify(details), createdAt, previousHash, eventHash]
    );
    return eventHash;
  }

  return Object.freeze({
    async getDevice(organisationId, deviceId) {
      const result = await pool.query(
        `SELECT id, organisation_id AS "organisationId", owner_member_id AS "ownerMemberId",
                label, platform, manufacturer, model, os_version AS "osVersion",
                app_version AS "appVersion", management_profile AS "managementProfile",
                status, paired_at AS "pairedAt", last_seen_at AS "lastSeenAt", revoked_at AS "revokedAt"
           FROM devices WHERE organisation_id = $1 AND id = $2 LIMIT 1`,
        [requireText(organisationId, 'ORGANISATION_REQUIRED', 128), requireText(deviceId, 'DEVICE_ID_REQUIRED', 128)]
      );
      return result.rows[0] ?? null;
    },

    async listDevices(organisationId) {
      const result = await pool.query(
        `SELECT id, organisation_id AS "organisationId", label, platform, manufacturer, model,
                os_version AS "osVersion", app_version AS "appVersion",
                management_profile AS "managementProfile", status, paired_at AS "pairedAt",
                last_seen_at AS "lastSeenAt", revoked_at AS "revokedAt"
           FROM devices WHERE organisation_id = $1 ORDER BY created_at DESC, id`,
        [requireText(organisationId, 'ORGANISATION_REQUIRED', 128)]
      );
      return result.rows;
    },

    async createDevice(record) {
      const id = randomUUID().replaceAll('-', '_');
      const result = await pool.query(
        `INSERT INTO devices
          (id, organisation_id, owner_member_id, label, platform, management_profile, status, created_at)
         VALUES ($1,$2,$3,$4,'android',$5,'pending_pairing',$6::timestamptz)
         RETURNING id, organisation_id AS "organisationId", owner_member_id AS "ownerMemberId",
                   label, platform, management_profile AS "managementProfile", status, created_at AS "createdAt"`,
        [id, requireText(record.organisationId, 'ORGANISATION_REQUIRED', 128),
          requireText(record.ownerMemberId, 'OWNER_MEMBER_REQUIRED', 128),
          requireText(record.label, 'DEVICE_LABEL_REQUIRED', 120),
          record.managementProfile === 'corporate_managed' ? 'corporate_managed' : 'personal',
          record.createdAt]
      );
      return result.rows[0];
    },

    async createPairingChallenge(record) {
      if (!ID.test(record?.id || '') || !ID.test(record?.deviceId || '') ||
          !HASH.test(record?.challengeHash || '')) throw new Error('PAIRING_CHALLENGE_RECORD_INVALID');
      return transaction(async client => {
        const result = await client.query(
          `INSERT INTO pairing_challenges (id, organisation_id, device_id, challenge_hash, created_at, expires_at)
           SELECT $1, d.organisation_id, d.id, $4, $5::timestamptz, $6::timestamptz
             FROM devices d
            WHERE d.organisation_id = $2 AND d.id = $3 AND d.status = 'pending_pairing'
           RETURNING id`,
          [record.id, record.organisationId, record.deviceId, record.challengeHash, record.createdAt, record.expiresAt]
        );
        if (result.rowCount !== 1) throw new Error('DEVICE_NOT_PENDING_PAIRING');
        return result.rows[0] ?? { id: record.id };
      });
    },

    async completePairing(input) {
      if (!ID.test(input?.challengeId || '') || !ID.test(input?.deviceId || '') ||
          !HASH.test(input?.challengeHash || '') || !ID.test(input?.credential?.id || '') ||
          !HASH.test(input?.credential?.credentialHash || '') ||
          typeof input.publicKey !== 'string' || input.publicKey.length < 300 || input.publicKey.length > 4096) {
        throw new Error('PAIRING_COMPLETION_INPUT_INVALID');
      }
      try {
        return await transaction(async client => {
        const consumed = await client.query(
          `SELECT id, organisation_id, device_id
             FROM izakhono_private.consume_pairing_challenge($1,$2,$3,$4::timestamptz)`,
          [input.challengeId, input.deviceId, input.challengeHash, input.now]
        );
        const challenge = consumed.rows[0];
        if (!challenge) throw new Error('PAIRING_NOT_AVAILABLE');

        const deviceResult = await client.query(
          `SELECT id, organisation_id, owner_member_id, label, platform, management_profile, status
             FROM devices WHERE organisation_id = $1 AND id = $2 FOR UPDATE`,
          [challenge.organisation_id, challenge.device_id]
        );
        const device = deviceResult.rows[0];
        if (!device || device.status !== 'pending_pairing') throw new Error('PAIRING_NOT_AVAILABLE');

        await client.query(
          `INSERT INTO device_credentials
            (id, organisation_id, device_id, public_key, credential_hash, created_at, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6::timestamptz,$7::timestamptz)`,
          [input.credential.id, challenge.organisation_id, challenge.device_id, input.publicKey,
            input.credential.credentialHash, input.credential.createdAt, input.credential.expiresAt]
        );
        const updated = await client.query(
          `UPDATE devices SET status = 'paired_pending_activation', paired_at = $3::timestamptz
            WHERE organisation_id = $1 AND id = $2 AND status = 'pending_pairing'
            RETURNING id, organisation_id AS "organisationId", owner_member_id AS "ownerMemberId",
                      label, platform, management_profile AS "managementProfile", status, paired_at AS "pairedAt"`,
          [challenge.organisation_id, challenge.device_id, input.now]
        );
        if (updated.rowCount !== 1) throw new Error('PAIRING_NOT_AVAILABLE');
        await appendAuditInTransaction(client, {
          ...input.auditEvent,
          organisationId: challenge.organisation_id,
          deviceId: challenge.device_id
        });
        return updated.rows[0];
        });
      } catch (error) {
        if (error?.message === 'PAIRING_NOT_AVAILABLE') return null;
        throw error;
      }
    },

    async appendAudit(event) {
      return transaction(client => appendAuditInTransaction(client, event));
    }
  });
}
