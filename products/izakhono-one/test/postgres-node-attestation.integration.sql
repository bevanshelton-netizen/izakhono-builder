-- Disposable PostgreSQL integration test only. This file must never target live Supabase.
-- Install a test-only trigger as the fixture owner. It rejects the final audit event so
-- the test can prove that the attestation RPC rolls back every preceding write.
CREATE OR REPLACE FUNCTION one.test_reject_verified_event() RETURNS trigger
LANGUAGE plpgsql AS $trigger$
BEGIN
  IF NEW.event_type = 'node.attestation.verified' THEN
    RAISE EXCEPTION 'injected_audit_append_failure';
  END IF;
  RETURN NEW;
END
$trigger$;

CREATE TRIGGER test_reject_verified_event
  BEFORE INSERT ON one.node_events
  FOR EACH ROW EXECUTE FUNCTION one.test_reject_verified_event();

SET ROLE service_role;
\set ON_ERROR_STOP on

INSERT INTO one.node_registry(node_id, environment, state)
VALUES ('NODE01', 'staging', 'registered');

SELECT one.enroll_node_attestation_key(jsonb_build_object(
  'key_id', 'node-key-old',
  'node_id', 'NODE01',
  'algorithm', 'Ed25519',
  'public_key_pem', '-----BEGIN PUBLIC KEY----- test fixture -----END PUBLIC KEY-----',
  'fingerprint', repeat('1', 64),
  'metadata', jsonb_build_object('test', true, 'actor_id', 'fixture-owner', 'authorization_policy', 'FORTRESS', 'authorization_action', 'manage')
));

SELECT one.rotate_node_attestation_key('node-key-old', jsonb_build_object(
  'key_id', 'node-key-active',
  'node_id', 'NODE01',
  'algorithm', 'Ed25519',
  'public_key_pem', '-----BEGIN PUBLIC KEY----- replacement fixture -----END PUBLIC KEY-----',
  'fingerprint', repeat('2', 64),
  'metadata', jsonb_build_object('test', true, 'actor_id', 'fixture-owner', 'authorization_policy', 'FORTRESS', 'authorization_action', 'manage')
));

-- First prove mismatch rejection and full rollback when the final audit append fails.
DO $$
DECLARE
  v_challenge_id uuid := '11111111-1111-4111-8111-111111111111';
  v_nonce text := 'test-nonce-0123456789abcdef';
  v_issued timestamptz := clock_timestamp();
  v_expiry timestamptz;
  v_statement jsonb;
  v_attestation jsonb;
  v_state text;
  v_health boolean;
  v_security boolean;
BEGIN
  v_expiry := v_issued + interval '55 seconds';

  PERFORM one.create_node_attestation_challenge(jsonb_build_object(
    'challenge_id', v_challenge_id,
    'created_by', 'fixture-owner',
    'nonce', v_nonce,
    'node_id', 'NODE01',
    'workload_id', 'izakhono-one',
    'environment', 'staging',
    'release_digest', 'sha256:' || repeat('a', 64),
    'issued_at', v_issued,
    'expires_at', v_expiry
  ));

  v_statement := jsonb_build_object(
    'protocol_version', 1,
    'algorithm', 'Ed25519',
    'challenge_id', v_challenge_id,
    'nonce', v_nonce,
    'node_id', 'NODE01',
    'workload_id', 'izakhono-one',
    'environment', 'staging',
    'release_digest', 'sha256:' || repeat('a', 64),
    'key_id', 'node-key-active',
    'created_at', v_issued,
    'expires_at', v_expiry
  );

  v_attestation := jsonb_build_object(
    'challenge_id', v_challenge_id,
    'nonce', v_nonce,
    'node_id', 'NODE01',
    'workload_id', 'izakhono-one',
    'environment', 'staging',
    'release_digest', 'sha256:' || repeat('a', 64),
    'key_id', 'node-key-active',
    'key_fingerprint', repeat('2', 64),
    'statement_digest', repeat('c', 64),
    'statement', v_statement,
    'evidence', jsonb_build_object(
      'health_verified', true,
      'security_verified', true,
      'evidence_reference', 'independent-evidence-fixture-01',
      'verifier', 'fixture-observer',
      'provider_evidence_digest', repeat('b', 64)
    ),
    'verified_at', clock_timestamp()
  );

  -- A wrong release digest must be rejected without consuming the challenge.
  BEGIN
    PERFORM one.commit_verified_node_attestation(
      v_attestation || jsonb_build_object('release_digest', 'sha256:' || repeat('d', 64))
    );
    RAISE EXCEPTION 'mismatched_release_was_accepted';
  EXCEPTION WHEN others THEN
    IF SQLERRM = 'mismatched_release_was_accepted' THEN RAISE; END IF;
  END;

  -- The trigger rejects the final audit append. Earlier writes must all roll back.
  BEGIN
    PERFORM one.commit_verified_node_attestation(v_attestation);
    RAISE EXCEPTION 'audit_failure_did_not_abort_attestation';
  EXCEPTION WHEN others THEN
    IF SQLERRM = 'audit_failure_did_not_abort_attestation' THEN RAISE; END IF;
    IF SQLERRM <> 'injected_audit_append_failure' THEN RAISE; END IF;
  END;

  IF EXISTS (
    SELECT 1 FROM one.node_attestation_challenges
    WHERE challenge_id = v_challenge_id AND used_at IS NOT NULL
  ) OR EXISTS (
    SELECT 1 FROM one.node_attestation_evidence
    WHERE challenge_id = v_challenge_id
  ) THEN
    RAISE EXCEPTION 'audit_failure_did_not_roll_back_challenge_and_evidence';
  END IF;

  SELECT state, health_evidence_verified, security_evidence_verified
    INTO v_state, v_health, v_security
    FROM one.node_registry WHERE node_id = 'NODE01';

  IF v_state <> 'registered' OR v_health OR v_security THEN
    RAISE EXCEPTION 'audit_failure_did_not_roll_back_node_readiness';
  END IF;
END $$;

-- Remove the injected failure as the fixture owner before the successful commit test.
RESET ROLE;
DROP TRIGGER test_reject_verified_event ON one.node_events;
DROP FUNCTION one.test_reject_verified_event();
SET ROLE service_role;

-- Now verify a successful atomic commit, replay denial, key revocation and grants.
DO $$
DECLARE
  v_challenge one.node_attestation_challenges%ROWTYPE;
  v_statement jsonb;
  v_attestation jsonb;
  v_state text;
  v_health boolean;
  v_security boolean;
  v_events integer;
  v_actor_events integer;
BEGIN
  SELECT * INTO v_challenge
    FROM one.node_attestation_challenges
    WHERE challenge_id = '11111111-1111-4111-8111-111111111111';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'persisted_challenge_missing';
  END IF;

  v_statement := jsonb_build_object(
    'protocol_version', 1,
    'algorithm', 'Ed25519',
    'challenge_id', v_challenge.challenge_id,
    'nonce', v_challenge.nonce,
    'node_id', v_challenge.node_id,
    'workload_id', v_challenge.workload_id,
    'environment', v_challenge.environment,
    'release_digest', v_challenge.release_digest,
    'key_id', 'node-key-active',
    'created_at', v_challenge.issued_at,
    'expires_at', v_challenge.expires_at
  );

  v_attestation := jsonb_build_object(
    'challenge_id', v_challenge.challenge_id,
    'nonce', v_challenge.nonce,
    'node_id', v_challenge.node_id,
    'workload_id', v_challenge.workload_id,
    'environment', v_challenge.environment,
    'release_digest', v_challenge.release_digest,
    'key_id', 'node-key-active',
    'key_fingerprint', repeat('2', 64),
    'statement_digest', repeat('c', 64),
    'statement', v_statement,
    'evidence', jsonb_build_object(
      'health_verified', true,
      'security_verified', true,
      'evidence_reference', 'independent-evidence-fixture-01',
      'verifier', 'fixture-observer',
      'provider_evidence_digest', repeat('b', 64)
    ),
    'verified_at', clock_timestamp()
  );

  PERFORM one.commit_verified_node_attestation(v_attestation);

  SELECT state, health_evidence_verified, security_evidence_verified
    INTO v_state, v_health, v_security
    FROM one.node_registry WHERE node_id = 'NODE01';

  IF v_state <> 'ready' OR NOT v_health OR NOT v_security THEN
    RAISE EXCEPTION 'verified_attestation_did_not_promote_node_atomically';
  END IF;

  -- The same one-time challenge cannot be consumed twice.
  BEGIN
    PERFORM one.commit_verified_node_attestation(v_attestation);
    RAISE EXCEPTION 'challenge_replay_was_accepted';
  EXCEPTION WHEN others THEN
    IF SQLERRM = 'challenge_replay_was_accepted' THEN RAISE; END IF;
  END;

  PERFORM one.revoke_node_attestation_key('node-key-active','fixture-owner');

  SELECT state, health_evidence_verified, security_evidence_verified
    INTO v_state, v_health, v_security
    FROM one.node_registry WHERE node_id = 'NODE01';

  IF v_state <> 'registered' OR v_health OR v_security THEN
    RAISE EXCEPTION 'key_revocation_did_not_clear_node_readiness';
  END IF;

  SELECT count(*) INTO v_events
    FROM one.node_events WHERE node_id = 'NODE01';

  IF v_events < 5 THEN
    RAISE EXCEPTION 'expected_attestation_audit_events_missing';
  END IF;

  SELECT count(*) INTO v_actor_events FROM one.node_events
   WHERE node_id='NODE01' AND payload->>'actor_id'='fixture-owner'
     AND payload->>'authorization_policy'='FORTRESS';
  IF v_actor_events < 4 THEN
    RAISE EXCEPTION 'fortress_actor_attribution_missing_from_key_and_challenge_audit';
  END IF;
END $$;

DO $$
BEGIN
  IF has_function_privilege('anon', 'one.commit_verified_node_attestation(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon_must_not_execute_attestation_rpc';
  END IF;

  IF has_function_privilege('authenticated', 'one.commit_verified_node_attestation(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated_must_not_execute_attestation_rpc';
  END IF;

  IF NOT has_function_privilege('service_role', 'one.commit_verified_node_attestation(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_must_execute_attestation_rpc';
  END IF;

  IF NOT (
    SELECT relrowsecurity
    FROM pg_class
    WHERE oid = 'one.node_attestation_evidence'::regclass
  ) THEN
    RAISE EXCEPTION 'attestation_evidence_rls_must_be_enabled';
  END IF;
END $$;


-- Verify live-session revocation, max lifetime and inactivity timeout.
RESET ROLE;
INSERT INTO auth.sessions (id, user_id, created_at, not_after, refreshed_at)
VALUES
 ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', now(), now()+interval '1 hour', now() AT TIME ZONE 'UTC'),
 ('44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333', now(), now()-interval '1 second', now() AT TIME ZONE 'UTC'),
 ('55555555-5555-4555-8555-555555555555', '33333333-3333-4333-8333-333333333333', now(), NULL, (now()-interval '1 hour') AT TIME ZONE 'UTC');

SET ROLE service_role;
DO $$
BEGIN
  IF one.validate_owner_session(
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333', 300
  ) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'active_owner_session_not_validated';
  END IF;

  IF one.validate_owner_session(
    '22222222-2222-4222-8222-222222222222',
    '44444444-4444-4444-8444-444444444444', 300
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'session_user_binding_not_enforced';
  END IF;

  IF one.validate_owner_session(
    '44444444-4444-4444-8444-444444444444',
    '33333333-3333-4333-8333-333333333333', 300
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'expired_owner_session_was_accepted';
  END IF;

  IF one.validate_owner_session(
    '55555555-5555-4555-8555-555555555555',
    '33333333-3333-4333-8333-333333333333', 300
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'idle_expired_owner_session_was_accepted';
  END IF;

  -- Runtime service_role cannot read Auth session records directly.
  BEGIN
    PERFORM 1 FROM auth.sessions LIMIT 1;
    RAISE EXCEPTION 'service_role_direct_session_read_was_accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
RESET ROLE;

DELETE FROM auth.sessions
WHERE id = '22222222-2222-4222-8222-222222222222';

SET ROLE service_role;
DO $$
BEGIN
  IF one.validate_owner_session(
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333', 300
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'revoked_owner_session_still_valid';
  END IF;
END $$;
RESET ROLE;

DO $$
DECLARE
  v_exposed text;
  v_function_owner text;
BEGIN
  IF has_function_privilege('anon', 'one.validate_owner_session(uuid,uuid,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'one.validate_owner_session(uuid,uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'public_roles_must_not_execute_owner_session_rpc';
  END IF;

  IF NOT has_function_privilege('service_role', 'one.validate_owner_session(uuid,uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_must_execute_owner_session_rpc';
  END IF;

  IF has_table_privilege('service_role', 'auth.sessions', 'SELECT')
     OR has_table_privilege('service_role', 'auth.sessions', 'UPDATE') THEN
    RAISE EXCEPTION 'service_role_must_not_read_or_update_auth_sessions_directly';
  END IF;

  SELECT pg_get_userbyid(p.proowner) INTO v_function_owner
    FROM pg_proc p
   WHERE p.oid = 'one.validate_owner_session(uuid,uuid,integer)'::regprocedure;

  IF NOT has_table_privilege(v_function_owner, 'auth.sessions', 'SELECT') THEN
    RAISE EXCEPTION 'owner_session_function_owner_must_read_auth_sessions';
  END IF;

  IF has_schema_privilege('anon', 'one', 'USAGE')
     OR has_schema_privilege('authenticated', 'one', 'USAGE')
     OR NOT has_schema_privilege('service_role', 'one', 'USAGE') THEN
    RAISE EXCEPTION 'one_schema_usage_privileges_not_least_privilege';
  END IF;

  SELECT setting INTO v_exposed
  FROM pg_db_role_setting s
  JOIN pg_roles r ON r.oid = s.setrole
  CROSS JOIN LATERAL unnest(s.setconfig) AS setting
  WHERE r.rolname = 'authenticator'
    AND setting LIKE 'pgrst.db_schemas=%'
  LIMIT 1;

  IF v_exposed IS DISTINCT FROM 'pgrst.db_schemas=public,graphql_public,storage,identity,one' THEN
    RAISE EXCEPTION 'postgrest_one_schema_exposure_not_applied_in_fixture';
  END IF;
END $$;

SELECT 'NODE01_POSTGRES_ATTESTATION_INTEGRATION=PASS' AS result;
