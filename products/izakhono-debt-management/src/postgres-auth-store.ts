export interface AuthPgResult<Row = Record<string, unknown>> { rows: Row[]; rowCount: number | null; }
export interface AuthPgConnection {
  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<AuthPgResult<Row>>;
  release(): void;
}
export interface AuthPgPool { connect(): Promise<AuthPgConnection>; }
export interface VerifiedAuthScope { organisationId: string; actorUserId: string; }
export interface AuthStoreOptions {
  pool: AuthPgPool;
  resolveSession(): Promise<VerifiedAuthScope | null>;
}
interface SessionFamilyRow { family_id: string; session_version: number; }
export interface NewAuthSession {
  id: string; tokenHash: string; familyId: string; sessionVersion: number;
  issuedAt: string; lastSeenAt: string; idleExpiresAt: string;
  absoluteExpiresAt: string; mfaVerifiedAt: string;
}
export type AuthStoreResult =
  | { ok: true }
  | { ok: false; reason: "UNAUTHENTICATED" | "INVALID_INPUT" | "NOT_FOUND" | "PERSISTENCE_FAILED" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;
function validDate(value: string): boolean { return Number.isFinite(Date.parse(value)); }
function validNewSession(input: NewAuthSession): boolean {
  return UUID.test(input.id) && UUID.test(input.familyId) && SHA256.test(input.tokenHash) &&
    Number.isInteger(input.sessionVersion) && input.sessionVersion > 0 &&
    [input.issuedAt,input.lastSeenAt,input.idleExpiresAt,input.absoluteExpiresAt,input.mfaVerifiedAt].every(validDate) &&
    Date.parse(input.issuedAt) <= Date.parse(input.lastSeenAt) &&
    Date.parse(input.lastSeenAt) < Date.parse(input.idleExpiresAt) &&
    Date.parse(input.idleExpiresAt) <= Date.parse(input.absoluteExpiresAt) &&
    Date.parse(input.mfaVerifiedAt) <= Date.parse(input.absoluteExpiresAt);
}

/** Atomic persistence primitives for an already-authenticated account.
 * Does not perform password verification, TOTP cryptography, token generation,
 * MFA-secret encryption or initial login. */
export function createPostgresAuthStore(options: AuthStoreOptions) {
  async function withOwnTenant<T>(work: (client: AuthPgConnection, scope: VerifiedAuthScope) => Promise<T>): Promise<T> {
    const scope = await options.resolveSession();
    if (!scope || !UUID.test(scope.organisationId) || !UUID.test(scope.actorUserId)) {
      throw new Error("A verified active authentication session is required");
    }
    const client = await options.pool.connect();
    let began = false;
    try {
      await client.query("BEGIN"); began = true;
      await client.query("SELECT set_config('app.tenant_id', $1, true), set_config('app.actor_id', $2, true)",
        [scope.organisationId, scope.actorUserId]);
      const value = await work(client, scope);
      await client.query("COMMIT"); began = false; return value;
    } catch (error) {
      if (began) { try { await client.query("ROLLBACK"); } catch { /* preserve original error */ } }
      throw error;
    } finally { client.release(); }
  }

  return {
    /** Atomic compare-and-set prevents a TOTP time-step from being replayed. */
    async consumeTotpStep(input: { factorId: string; timeStep: number }): Promise<AuthStoreResult> {
      if (!UUID.test(input.factorId) || !Number.isSafeInteger(input.timeStep) || input.timeStep < 0)
        return { ok: false, reason: "INVALID_INPUT" };
      try {
        const changed = await withOwnTenant(async (client, scope) => {
          const result = await client.query(
            "UPDATE mfa_factors SET last_accepted_step = $4 " +
            "WHERE id = $1::uuid AND user_id = $2::uuid AND organisation_id = $3::uuid " +
            "AND confirmed_at IS NOT NULL AND disabled_at IS NULL " +
            "AND (last_accepted_step IS NULL OR last_accepted_step < $4) RETURNING id",
            [input.factorId, scope.actorUserId, scope.organisationId, input.timeStep]);
          return result.rowCount === 1;
        });
        return changed ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
      } catch { return { ok: false, reason: "PERSISTENCE_FAILED" }; }
    },

    /** A recovery hash is consumed exactly once by one atomic UPDATE. */
    async consumeRecoveryCode(codeHash: string): Promise<AuthStoreResult> {
      if (!SHA256.test(codeHash)) return { ok: false, reason: "INVALID_INPUT" };
      try {
        const changed = await withOwnTenant(async (client, scope) => {
          const result = await client.query(
            "UPDATE mfa_recovery_codes SET consumed_at = now() " +
            "WHERE user_id = $1::uuid AND organisation_id = $2::uuid " +
            "AND code_hash = $3 AND consumed_at IS NULL RETURNING id",
            [scope.actorUserId, scope.organisationId, codeHash]);
          return result.rowCount === 1;
        });
        return changed ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
      } catch { return { ok: false, reason: "PERSISTENCE_FAILED" }; }
    },

    /** Persist a fresh MFA-verified session after an external token generator hashes its token. */
    async createSession(input: NewAuthSession): Promise<AuthStoreResult> {
      if (!validNewSession(input)) return { ok: false, reason: "INVALID_INPUT" };
      try {
        await withOwnTenant(async (client, scope) => {
          await client.query(
            "INSERT INTO auth_sessions (id,user_id,organisation_id,token_hash,family_id,session_version," +
            "issued_at,last_seen_at,idle_expires_at,absolute_expires_at,mfa_verified_at) " +
            "VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$5::uuid,$6,$7::timestamptz,$8::timestamptz," +
            "$9::timestamptz,$10::timestamptz,$11::timestamptz)",
            [input.id,scope.actorUserId,scope.organisationId,input.tokenHash,input.familyId,input.sessionVersion,
             input.issuedAt,input.lastSeenAt,input.idleExpiresAt,input.absoluteExpiresAt,input.mfaVerifiedAt]);
          await client.query(
            "INSERT INTO auth_security_events (organisation_id,actor_user_id,subject_user_id,event_type,outcome) " +
            "VALUES ($1::uuid,$2::uuid,$2::uuid,'auth.session_created','success')",
            [scope.organisationId,scope.actorUserId]);
        });
        return { ok: true };
      } catch { return { ok: false, reason: "PERSISTENCE_FAILED" }; }
    },

    /** Refresh rotation revokes the old session and inserts its replacement atomically. */
    async rotateSession(input: { oldSessionId: string; replacement: NewAuthSession }): Promise<AuthStoreResult> {
      if (!UUID.test(input.oldSessionId) || !validNewSession(input.replacement))
        return { ok: false, reason: "INVALID_INPUT" };
      try {
        await withOwnTenant(async (client, scope) => {
          const old = await client.query(
            "SELECT id, family_id, session_version FROM auth_sessions WHERE id = $1::uuid AND user_id = $2::uuid " +
            "AND organisation_id = $3::uuid AND revoked_at IS NULL " +
            "AND idle_expires_at > now() AND absolute_expires_at > now() FOR UPDATE",
            [input.oldSessionId,scope.actorUserId,scope.organisationId]);
          const oldSession = old.rows[0] as SessionFamilyRow | undefined;
          if (old.rowCount !== 1 || !oldSession ||
              oldSession.family_id !== input.replacement.familyId ||
              oldSession.session_version !== input.replacement.sessionVersion) {
            throw new Error("Session family or version is not valid for rotation");
          }
          // Insert first because replaced_by_session_id is an immediate self-FK.
          // If the guarded revocation fails, the enclosing transaction rolls this back.
          await client.query(
            "INSERT INTO auth_sessions (id,user_id,organisation_id,token_hash,family_id,session_version," +
            "issued_at,last_seen_at,idle_expires_at,absolute_expires_at,mfa_verified_at) " +
            "VALUES ($1::uuid,$2::uuid,$3::uuid,$4,$5::uuid,$6,$7::timestamptz,$8::timestamptz," +
            "$9::timestamptz,$10::timestamptz,$11::timestamptz)",
            [input.replacement.id,scope.actorUserId,scope.organisationId,input.replacement.tokenHash,
             input.replacement.familyId,input.replacement.sessionVersion,input.replacement.issuedAt,
             input.replacement.lastSeenAt,input.replacement.idleExpiresAt,
             input.replacement.absoluteExpiresAt,input.replacement.mfaVerifiedAt]);
          const revoked = await client.query(
            "UPDATE auth_sessions SET revoked_at = now(), revoke_reason = 'refresh_rotated', " +
            "replaced_by_session_id = $4::uuid WHERE id = $1::uuid AND user_id = $2::uuid " +
            "AND organisation_id = $3::uuid AND revoked_at IS NULL RETURNING id",
            [input.oldSessionId,scope.actorUserId,scope.organisationId,input.replacement.id]);
          if (revoked.rowCount !== 1) throw new Error("Session rotation lost its lock");
          await client.query(
            "INSERT INTO auth_security_events (organisation_id,actor_user_id,subject_user_id,event_type,outcome) " +
            "VALUES ($1::uuid,$2::uuid,$2::uuid,'auth.session_revoked','success')",
            [scope.organisationId,scope.actorUserId]);
        });
        return { ok: true };
      } catch { return { ok: false, reason: "PERSISTENCE_FAILED" }; }
    },

    async revokeOwnSession(sessionId: string, reason: string): Promise<AuthStoreResult> {
      if (!UUID.test(sessionId) || !reason.trim() || reason.length > 120)
        return { ok: false, reason: "INVALID_INPUT" };
      try {
        const changed = await withOwnTenant(async (client, scope) => {
          const result = await client.query(
            "UPDATE auth_sessions SET revoked_at = now(), revoke_reason = $4 " +
            "WHERE id = $1::uuid AND user_id = $2::uuid AND organisation_id = $3::uuid " +
            "AND revoked_at IS NULL RETURNING id",
            [sessionId,scope.actorUserId,scope.organisationId,reason]);
          if (result.rowCount === 1) await client.query(
            "INSERT INTO auth_security_events (organisation_id,actor_user_id,subject_user_id,event_type,outcome,metadata) " +
            "VALUES ($1::uuid,$2::uuid,$2::uuid,'auth.logout','success',jsonb_build_object('reason',$3))",
            [scope.organisationId,scope.actorUserId,reason]);
          return result.rowCount === 1;
        });
        return changed ? { ok: true } : { ok: false, reason: "NOT_FOUND" };
      } catch { return { ok: false, reason: "PERSISTENCE_FAILED" }; }
    },
  };
}
