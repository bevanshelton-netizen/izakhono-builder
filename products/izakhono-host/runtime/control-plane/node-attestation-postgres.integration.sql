-- Run after applying the proposal in a disposable PostgreSQL database.
\set ON_ERROR_STOP on

DO $$
BEGIN
  IF has_function_privilege('anon','one.commit_verified_node_attestation(jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','one.commit_verified_node_attestation(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'untrusted_role_can_execute_commit_rpc';
  END IF;
  IF NOT has_function_privilege('service_role','one.commit_verified_node_attestation(jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role_missing_commit_rpc';
  END IF;
  IF NOT has_table_privilege('service_role','one.node_registry','UPDATE')
     OR NOT has_table_privilege('service_role','one.node_events','INSERT') THEN
    RAISE EXCEPTION 'service_role_missing_baseline_table_grants';
  END IF;
END $$;

SET ROLE service_role;
SELECT one.enroll_node_attestation_key(jsonb_build_object(
  'key_id','test-key-1','node_id','NODE01','algorithm','Ed25519',
  'public_key_pem','-----BEGIN PUBLIC KEY----- test-only -----END PUBLIC KEY-----',
  'fingerprint',repeat('a',64)
));

-- Successful commit: one challenge, one evidence row, one event, registry updated.
SELECT one.create_node_attestation_challenge(jsonb_build_object(
  'challenge_id','10000000-0000-4000-8000-000000000001',
  'nonce','nonce-success-1','node_id','NODE01','workload_id','test-workload',
  'environment','test','release_digest','sha256:'||repeat('b',64),
  'issued_at',now(),'expires_at',now()+interval '30 seconds'
));
SELECT one.commit_verified_node_attestation(jsonb_build_object(
  'challenge_id','10000000-0000-4000-8000-000000000001','node_id','NODE01',
  'key_id','test-key-1','key_fingerprint',repeat('a',64),
  'workload_id','test-workload','environment','test',
  'release_digest','sha256:'||repeat('b',64),'nonce','nonce-success-1',
  'statement_digest',repeat('c',64),'statement',jsonb_build_object('test',true),
  'evidence',jsonb_build_object('health_verified',true,'security_verified',true),
  'verified_at',now()
));

DO $$
BEGIN
  IF (SELECT count(*) FROM one.node_attestation_evidence) <> 1 THEN RAISE EXCEPTION 'success_evidence_count_wrong'; END IF;
  IF (SELECT count(*) FROM one.node_events WHERE event_type='node.attestation.verified') <> 1 THEN RAISE EXCEPTION 'success_event_count_wrong'; END IF;
  IF NOT (SELECT health_evidence_verified AND security_evidence_verified AND health='healthy' FROM one.node_registry WHERE node_id='NODE01') THEN
    RAISE EXCEPTION 'registry_not_updated';
  END IF;
END $$;

-- Replay must fail.
DO $$
BEGIN
  BEGIN
    PERFORM one.commit_verified_node_attestation(jsonb_build_object(
      'challenge_id','10000000-0000-4000-8000-000000000001','node_id','NODE01',
      'key_id','test-key-1','key_fingerprint',repeat('a',64),
      'workload_id','test-workload','environment','test',
      'release_digest','sha256:'||repeat('b',64),'nonce','nonce-success-1',
      'statement_digest',repeat('c',64),'statement',jsonb_build_object('test',true),
      'evidence',jsonb_build_object('health_verified',true,'security_verified',true),
      'verified_at',now()
    ));
    RAISE EXCEPTION 'replay_was_accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
END $$;

-- Rollback test: a failing event insert must roll back challenge consumption,
-- evidence insertion, and registry update as one transaction.
SELECT one.create_node_attestation_challenge(jsonb_build_object(
  'challenge_id','10000000-0000-4000-8000-000000000002',
  'nonce','nonce-rollback-1','node_id','NODE01','workload_id','test-workload',
  'environment','test','release_digest','sha256:'||repeat('d',64),
  'issued_at',now(),'expires_at',now()+interval '30 seconds'
));
RESET ROLE;
CREATE FUNCTION one.reject_attestation_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.event_type='node.attestation.verified' THEN RAISE EXCEPTION 'forced_event_failure'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reject_attestation_event BEFORE INSERT ON one.node_events
FOR EACH ROW EXECUTE FUNCTION one.reject_attestation_event();
SET ROLE service_role;
DO $$
BEGIN
  BEGIN
    PERFORM one.commit_verified_node_attestation(jsonb_build_object(
      'challenge_id','10000000-0000-4000-8000-000000000002','node_id','NODE01',
      'key_id','test-key-1','key_fingerprint',repeat('a',64),
      'workload_id','test-workload','environment','test',
      'release_digest','sha256:'||repeat('d',64),'nonce','nonce-rollback-1',
      'statement_digest',repeat('e',64),'statement',jsonb_build_object('test',true),
      'evidence',jsonb_build_object('health_verified',true,'security_verified',true),
      'verified_at',now()
    ));
    RAISE EXCEPTION 'forced_failure_did_not_abort';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM='forced_failure_did_not_abort' THEN RAISE; END IF;
    IF SQLERRM <> 'forced_event_failure' THEN RAISE; END IF;
  END;
END $$;
RESET ROLE;
DROP TRIGGER reject_attestation_event ON one.node_events;
DROP FUNCTION one.reject_attestation_event();
SET ROLE service_role;
DO $$
BEGIN
  IF (SELECT used_at IS NOT NULL FROM one.node_attestation_challenges WHERE challenge_id='10000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'rollback_did_not_restore_challenge';
  END IF;
  IF (SELECT count(*) FROM one.node_attestation_evidence) <> 1 THEN RAISE EXCEPTION 'rollback_left_evidence'; END IF;
END $$;

-- Leave one challenge for two independent concurrent PostgreSQL sessions.
SELECT one.create_node_attestation_challenge(jsonb_build_object(
  'challenge_id','10000000-0000-4000-8000-000000000003',
  'nonce','nonce-concurrent-1','node_id','NODE01','workload_id','test-workload',
  'environment','test','release_digest','sha256:'||repeat('f',64),
  'issued_at',now(),'expires_at',now()+interval '30 seconds'
));

-- Revoke active key; active-key RPC must no longer return a key.
SELECT one.revoke_node_attestation_key('test-key-1');
DO $$
BEGIN
  IF one.get_active_node_attestation_key('NODE01','test-key-1') IS NOT NULL THEN
    RAISE EXCEPTION 'revoked_key_still_active';
  END IF;
END $$;
RESET ROLE;
