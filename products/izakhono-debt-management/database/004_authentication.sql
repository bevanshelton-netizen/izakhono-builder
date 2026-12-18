-- IZAKHONO DEBT OS — durable authentication data model.
-- Apply after migrations 001–003 in a disposable development database first.
-- This migration stores credential/session material only; it does not authenticate users.
-- Encryption keys, token generation, password hashing and TOTP verification remain server duties.

CREATE TABLE user_credentials (
  user_id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL,
  password_hash text NOT NULL CHECK (length(password_hash) >= 20),
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  failed_login_count integer NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until timestamptz,
  credential_version integer NOT NULL DEFAULT 1 CHECK (credential_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, organisation_id) REFERENCES app_users(id, organisation_id),
  UNIQUE (user_id, organisation_id)
);

CREATE TABLE mfa_factors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organisation_id uuid NOT NULL,
  factor_type text NOT NULL DEFAULT 'totp' CHECK (factor_type = 'totp'),
  secret_ciphertext bytea NOT NULL CHECK (octet_length(secret_ciphertext) >= 16),
  secret_nonce bytea NOT NULL CHECK (octet_length(secret_nonce) = 12),
  encryption_key_version text NOT NULL CHECK (length(encryption_key_version) BETWEEN 1 AND 80),
  confirmed_at timestamptz,
  last_accepted_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  FOREIGN KEY (user_id, organisation_id) REFERENCES app_users(id, organisation_id),
  CHECK (last_accepted_step IS NULL OR last_accepted_step >= 0)
);
CREATE UNIQUE INDEX mfa_one_active_totp_per_user
  ON mfa_factors(user_id) WHERE factor_type = 'totp' AND disabled_at IS NULL;
CREATE INDEX mfa_factors_tenant_user_idx ON mfa_factors(organisation_id, user_id);

CREATE TABLE mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organisation_id uuid NOT NULL,
  code_hash char(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  FOREIGN KEY (user_id, organisation_id) REFERENCES app_users(id, organisation_id),
  UNIQUE (user_id, code_hash)
);
CREATE INDEX mfa_recovery_codes_available_idx
  ON mfa_recovery_codes(organisation_id, user_id) WHERE consumed_at IS NULL;

CREATE TABLE auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organisation_id uuid NOT NULL,
  token_hash char(64) NOT NULL UNIQUE,
  family_id uuid NOT NULL,
  session_version integer NOT NULL CHECK (session_version > 0),
  issued_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  idle_expires_at timestamptz NOT NULL,
  absolute_expires_at timestamptz NOT NULL,
  mfa_verified_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  replaced_by_session_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, organisation_id) REFERENCES app_users(id, organisation_id),
  UNIQUE (id, organisation_id),
  FOREIGN KEY (replaced_by_session_id, organisation_id) REFERENCES auth_sessions(id, organisation_id),
  CHECK (idle_expires_at <= absolute_expires_at),
  CHECK (issued_at <= last_seen_at),
  CHECK (last_seen_at <= absolute_expires_at),
  CHECK (mfa_verified_at IS NULL OR mfa_verified_at <= absolute_expires_at),
  CHECK (revoke_reason IS NULL OR revoked_at IS NOT NULL)
);
CREATE INDEX auth_sessions_active_user_idx
  ON auth_sessions(organisation_id, user_id, absolute_expires_at)
  WHERE revoked_at IS NULL;
CREATE INDEX auth_sessions_family_idx ON auth_sessions(family_id);

CREATE TABLE auth_one_time_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  organisation_id uuid NOT NULL,
  token_type text NOT NULL CHECK (token_type IN ('password_reset','invitation')),
  token_hash char(64) NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  issued_by uuid,
  FOREIGN KEY (user_id, organisation_id) REFERENCES app_users(id, organisation_id),
  FOREIGN KEY (issued_by, organisation_id) REFERENCES app_users(id, organisation_id),
  CHECK (expires_at > issued_at),
  CHECK (consumed_at IS NULL OR consumed_at >= issued_at)
);
CREATE INDEX auth_one_time_tokens_available_idx
  ON auth_one_time_tokens(organisation_id, user_id, token_type, expires_at)
  WHERE consumed_at IS NULL;

CREATE TABLE auth_security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  actor_user_id uuid,
  subject_user_id uuid,
  event_type text NOT NULL CHECK (event_type IN (
    'auth.login_succeeded','auth.login_failed','auth.logout','auth.session_created','auth.session_revoked',
    'auth.password_reset_requested','auth.password_reset_completed',
    'auth.mfa_enrolment_started','auth.mfa_enrolment_completed',
    'auth.mfa_recovery_used','auth.mfa_reset','auth.refresh_reuse_detected',
    'auth.account_locked'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success','denied','error')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (actor_user_id, organisation_id) REFERENCES app_users(id, organisation_id),
  FOREIGN KEY (subject_user_id, organisation_id) REFERENCES app_users(id, organisation_id)
);
CREATE INDEX auth_security_events_tenant_time_idx
  ON auth_security_events(organisation_id, occurred_at DESC);

-- Every authentication record is tenant-scoped. The trusted auth service must
-- set app.tenant_id transaction-locally after resolving an authorised membership.
-- No browser-facing role receives direct database access.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'user_credentials','mfa_factors','mfa_recovery_codes',
    'auth_sessions','auth_one_time_tokens','auth_security_events'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organisation_id::text = current_setting(''app.tenant_id'', true)) WITH CHECK (organisation_id::text = current_setting(''app.tenant_id'', true))',
      t || '_tenant_policy', t
    );
  END LOOP;
END $$;

-- Auth security history is append-only. Mutable token/session state remains
-- in its dedicated records and must be changed through audited service transactions.
CREATE FUNCTION prevent_auth_security_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'auth_security_events is append-only';
END;
$$;
CREATE TRIGGER auth_security_events_no_update_delete
  BEFORE UPDATE OR DELETE ON auth_security_events
  FOR EACH ROW EXECUTE FUNCTION prevent_auth_security_event_mutation();

-- This migration deliberately does not insert passwords, issue tokens, create
-- MFA secrets, mark users active, or enable production authentication.
