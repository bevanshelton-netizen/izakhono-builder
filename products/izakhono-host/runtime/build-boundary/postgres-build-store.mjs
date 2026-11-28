import crypto from 'node:crypto';

const TABLES = `
CREATE TABLE IF NOT EXISTS izakhono_build_authorizations (
  request_id text PRIMARY KEY,
  jti uuid NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  project_id text NOT NULL,
  source_commit_sha text NOT NULL,
  source_policy_id text NOT NULL,
  source_policy_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE izakhono_build_authorizations ADD COLUMN IF NOT EXISTS source_policy_id text NOT NULL DEFAULT 'legacy-unbound';
ALTER TABLE izakhono_build_authorizations ADD COLUMN IF NOT EXISTS source_policy_digest text NOT NULL DEFAULT 'sha256:' || repeat('0',64);
CREATE INDEX IF NOT EXISTS izakhono_build_authorizations_expiry_idx
  ON izakhono_build_authorizations (expires_at);
CREATE TABLE IF NOT EXISTS izakhono_build_token_redemptions (
  jti uuid PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS izakhono_build_token_redemptions_expiry_idx
  ON izakhono_build_token_redemptions (expires_at);
CREATE TABLE IF NOT EXISTS izakhono_build_audit (
  id bigserial PRIMARY KEY,
  event_id uuid NOT NULL UNIQUE,
  event jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS izakhono_build_audit_created_idx
  ON izakhono_build_audit (created_at);
`;

export function createPostgresBuildStore(pool) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function') throw new TypeError('A PostgreSQL-compatible pool is required');
  let initPromise;
  const initialize = async () => {
    if (!initPromise) initPromise = pool.query(TABLES).catch(error => { initPromise = null; throw error; });
    await initPromise;
  };
  return {
    async initialize() { await initialize(); },
    async authorizeOnce(requestId, record, auditEvent) {
      await initialize();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          'INSERT INTO izakhono_build_authorizations(request_id,jti,expires_at,project_id,source_commit_sha,source_policy_id,source_policy_digest) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [requestId,record.jti,record.expires_at,record.project_id,record.source_commit_sha,record.source_policy_id,record.source_policy_digest]
        );
        await client.query(
          'INSERT INTO izakhono_build_audit(event_id,event) VALUES($1,$2::jsonb)',
          [crypto.randomUUID(),JSON.stringify(auditEvent)]
        );
        await client.query('COMMIT');
        return true;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error.code === '23505') return false;
        throw error;
      } finally { client.release(); }
    },
    async consumeJti(jti, expiresAt, auditEvent = { action:'build.authorization_redeemed', jti }) {
      await initialize();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('INSERT INTO izakhono_build_token_redemptions(jti,expires_at) VALUES($1,$2)',[jti,expiresAt]);
        await client.query('INSERT INTO izakhono_build_audit(event_id,event) VALUES($1,$2::jsonb)',[crypto.randomUUID(),JSON.stringify(auditEvent)]);
        await client.query('COMMIT');
        return true;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error.code === '23505') return false;
        throw error;
      } finally { client.release(); }
    },
    async appendAudit(event) {
      await initialize();
      await pool.query('INSERT INTO izakhono_build_audit(event_id,event) VALUES($1,$2::jsonb)',[crypto.randomUUID(),JSON.stringify(event)]);
    },
    async pruneExpired(now = new Date()) {
      await initialize();
      const client=await pool.connect();
      try {
        await client.query('BEGIN');
        const redemptions=await client.query('DELETE FROM izakhono_build_token_redemptions WHERE expires_at < $1',[now]);
        await client.query('COMMIT');
        // Keep request-ID tombstones permanently: pruning them would permit an old idempotency key to be replayed.
        return {authorizations:0,redemptions:redemptions.rowCount};
      } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
      finally { client.release(); }
    }
  };
}
