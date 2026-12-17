-- Synthetic auth storage/RLS smoke test.
-- Run as the restricted debt_rls_test role after migrations 001–004.
BEGIN;

SET LOCAL app.tenant_id = '11111111-1111-4111-8111-111111111111';
SET LOCAL app.actor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

INSERT INTO organisations (id, legal_name)
VALUES ('11111111-1111-4111-8111-111111111111', 'AUTH TEST TENANT A');
INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '11111111-1111-4111-8111-111111111111',
        'auth-a@test.invalid','Auth Test A','creditor_admin','active',true);
INSERT INTO user_credentials (user_id, organisation_id, password_hash)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '11111111-1111-4111-8111-111111111111',
        '$argon2id$v=19$m=65536,t=3,p=1$synthetic-salt$synthetic-hash-not-a-real-credential');
INSERT INTO mfa_factors (
  user_id, organisation_id, secret_ciphertext, secret_nonce,
  encryption_key_version, confirmed_at, last_accepted_step
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  decode(repeat('ab',32),'hex'), decode(repeat('cd',12),'hex'),
  'test-key-v1', now(), 123456
);
INSERT INTO mfa_recovery_codes (user_id, organisation_id, code_hash)
VALUES ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        '11111111-1111-4111-8111-111111111111',
        repeat('a',64));
INSERT INTO auth_sessions (
  user_id, organisation_id, token_hash, family_id, session_version,
  issued_at, last_seen_at, idle_expires_at, absolute_expires_at, mfa_verified_at
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  repeat('b',64), 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 1,
  now(), now(), now() + interval '10 minutes', now() + interval '1 hour', now()
);
INSERT INTO auth_one_time_tokens (
  user_id, organisation_id, token_type, token_hash, expires_at, issued_by
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'password_reset', repeat('c',64), now() + interval '15 minutes',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);
INSERT INTO auth_security_events (
  organisation_id, actor_user_id, subject_user_id, event_type, outcome
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'auth.mfa_enrolment_completed','success'
);

DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM user_credentials;
  IF n <> 1 THEN RAISE EXCEPTION 'AUTH TEST: credential row missing'; END IF;
  SELECT count(*) INTO n FROM mfa_factors WHERE confirmed_at IS NOT NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'AUTH TEST: confirmed MFA factor missing'; END IF;
  SELECT count(*) INTO n FROM auth_sessions WHERE revoked_at IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'AUTH TEST: session row missing'; END IF;
  SELECT count(*) INTO n FROM auth_one_time_tokens
   WHERE token_hash = repeat('c',64) AND expires_at > issued_at AND consumed_at IS NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'AUTH TEST: valid hashed one-time token missing'; END IF;
END $$;

-- Tenant B cannot read or write tenant A authentication records.
SET LOCAL app.tenant_id = '22222222-2222-4222-8222-222222222222';
SET LOCAL app.actor_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
INSERT INTO organisations (id, legal_name)
VALUES ('22222222-2222-4222-8222-222222222222', 'AUTH TEST TENANT B');
INSERT INTO app_users (id, organisation_id, email, display_name, role, status, mfa_enrolled)
VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        '22222222-2222-4222-8222-222222222222',
        'auth-b@test.invalid','Auth Test B','creditor_admin','active',true);

DO $$
DECLARE n integer; denied boolean := false;
BEGIN
  SELECT count(*) INTO n FROM auth_sessions
   WHERE token_hash = repeat('b',64);
  IF n <> 0 THEN RAISE EXCEPTION 'AUTH RLS FAILURE: tenant B read tenant A session'; END IF;
  SELECT count(*) INTO n FROM auth_one_time_tokens
   WHERE token_hash = repeat('c',64);
  IF n <> 0 THEN RAISE EXCEPTION 'AUTH RLS FAILURE: tenant B read tenant A reset token'; END IF;
  BEGIN
    INSERT INTO auth_security_events (
      organisation_id, actor_user_id, subject_user_id, event_type, outcome
    ) VALUES (
      '11111111-1111-4111-8111-111111111111',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'auth.login_succeeded','success'
    );
  EXCEPTION WHEN insufficient_privilege THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'AUTH RLS FAILURE: tenant B wrote tenant A event'; END IF;
END $$;

-- Auth security events cannot be modified or deleted.
SET LOCAL app.tenant_id = '11111111-1111-4111-8111-111111111111';
SET LOCAL app.actor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
DO $$
DECLARE denied boolean := false;
BEGIN
  BEGIN
    UPDATE auth_security_events SET outcome = 'denied'
     WHERE event_type = 'auth.mfa_enrolment_completed';
  EXCEPTION WHEN raise_exception THEN denied := true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'AUTH AUDIT FAILURE: security event was mutable'; END IF;
END $$;

ROLLBACK;
