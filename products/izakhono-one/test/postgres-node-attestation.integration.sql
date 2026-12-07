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

INSERT INTO auth.sessions(id,user_id,created_at,not_after,refreshed_at)
VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',now(),now()+interval '1 hour',now() AT TIME ZONE 'UTC'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',now(),now()-interval '1 second',now() AT TIME ZONE 'UTC'),
 ('ffffffff-ffff-4fff-8fff-ffffffffffff','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',now(),NULL,(now()-interval '1 hour') AT TIME ZONE 'UTC');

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
  'metadata', jsonb_build_object('test', true)
));

SELECT one.rotate_node_attestation_key('node-key-old', jsonb_build_object(
  'key_id', 'node-key-active',
  'node_id', 'NODE01',
  'algorithm', 'Ed25519',
  'public_key_pem', '-----BEGIN PUBLIC KEY----- replacement fixture -----END PUBLIC KEY-----',
  'fingerprint', repeat('2', 64),
  'metadata', jsonb_build_object('test', true)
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

  PERFORM one.revoke_node_attestation_key('node-key-active');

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


DO $$
BEGIN
  IF NOT one.is_auth_session_active(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 300
  ) THEN
    RAISE EXCEPTION 'active_supabase_auth_session_was_rejected';
  END IF;

  IF one.is_auth_session_active(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 300
  ) THEN
    RAISE EXCEPTION 'session_user_mismatch_was_accepted';
  END IF;

  IF one.is_auth_session_active(
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 300
  ) THEN
    RAISE EXCEPTION 'expired_session_was_accepted';
  END IF;

  IF one.is_auth_session_active(
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 300
  ) THEN
    RAISE EXCEPTION 'signed_out_or_missing_session_was_accepted';
  END IF;

  IF one.is_auth_session_active(
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 300
  ) THEN
    RAISE EXCEPTION 'idle_expired_session_was_accepted';
  END IF;

  -- The runtime role must not be able to read Auth session rows directly.
  BEGIN
    PERFORM 1 FROM auth.sessions LIMIT 1;
    RAISE EXCEPTION 'service_role_direct_session_read_was_accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

RESET ROLE;

DO $$
BEGIN
  IF has_table_privilege('service_role', 'auth.sessions', 'SELECT') THEN
    RAISE EXCEPTION 'service_role_must_not_read_auth_sessions_directly';
  END IF;

  IF has_function_privilege('anon', 'one.is_auth_session_active(uuid,uuid,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'one.is_auth_session_active(uuid,uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'public_roles_must_not_execute_session_check';
  END IF;

  IF NOT has_function_privilege('service_role', 'one.is_auth_session_active(uuid,uuid,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role_must_execute_session_check';
  END IF;

  IF NOT (
    SELECT p.prosecdef
      FROM pg_proc p
     WHERE p.oid = 'one.is_auth_session_active(uuid,uuid,integer)'::regprocedure
  ) THEN
    RAISE EXCEPTION 'session_check_must_be_security_definer';
  END IF;

  IF NOT has_table_privilege(
    (SELECT pg_get_userbyid(p.proowner)
       FROM pg_proc p
      WHERE p.oid = 'one.is_auth_session_active(uuid,uuid,integer)'::regprocedure),
    'auth.sessions',
    'SELECT'
  ) THEN
    RAISE EXCEPTION 'session_check_owner_must_read_auth_sessions';
  END IF;
END $$;

SELECT 'NODE01_POSTGRES_ATTESTATION_INTEGRATION=PASS' AS result;
