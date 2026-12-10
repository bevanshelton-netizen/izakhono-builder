#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the disposable CI PostgreSQL database}"
first_log="$(mktemp)"
second_log="$(mktemp)"
cleanup() { rm -f "$first_log" "$second_log"; }
trap cleanup EXIT

# Create a dedicated challenge and a trigger that holds the first transaction
# after it has locked/marked the challenge, giving the second session time to race.
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE one.test_node_attestation_race_payload (
  id integer PRIMARY KEY,
  payload jsonb NOT NULL
);
GRANT SELECT, INSERT ON one.test_node_attestation_race_payload TO service_role;

CREATE OR REPLACE FUNCTION one.test_delay_race_evidence_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.challenge_id = '22222222-2222-4222-8222-222222222222'::uuid THEN
    PERFORM pg_sleep(2);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER test_delay_race_evidence_insert
BEFORE INSERT ON one.node_attestation_evidence
FOR EACH ROW EXECUTE FUNCTION one.test_delay_race_evidence_insert();

INSERT INTO one.node_registry(node_id, environment, state)
VALUES ('NODE01-RACE', 'staging', 'registered');

SET ROLE service_role;
SELECT one.enroll_node_attestation_key(jsonb_build_object(
  'key_id', 'node-key-race',
  'node_id', 'NODE01-RACE',
  'algorithm', 'Ed25519',
  'public_key_pem', '-----BEGIN PUBLIC KEY----- race fixture -----END PUBLIC KEY-----',
  'fingerprint', repeat('3', 64),
  'metadata', jsonb_build_object('test', true, 'actor_id', 'fixture-owner', 'authorization_policy', 'FORTRESS', 'authorization_action', 'manage')
));

DO $$
DECLARE
  v_issued timestamptz := clock_timestamp();
  v_expires timestamptz;
  v_challenge uuid := '22222222-2222-4222-8222-222222222222';
  v_nonce text := 'race-nonce-0123456789abcdef';
  v_statement jsonb;
  v_payload jsonb;
BEGIN
  v_expires := v_issued + interval '55 seconds';
  PERFORM one.create_node_attestation_challenge(jsonb_build_object(
    'challenge_id', v_challenge,
    'created_by', 'fixture-owner',
    'nonce', v_nonce,
    'node_id', 'NODE01-RACE',
    'workload_id', 'izakhono-one',
    'environment', 'staging',
    'release_digest', 'sha256:' || repeat('e', 64),
    'issued_at', v_issued,
    'expires_at', v_expires
  ));
  v_statement := jsonb_build_object(
    'protocol_version', 1,
    'algorithm', 'Ed25519',
    'challenge_id', v_challenge,
    'nonce', v_nonce,
    'node_id', 'NODE01-RACE',
    'workload_id', 'izakhono-one',
    'environment', 'staging',
    'release_digest', 'sha256:' || repeat('e', 64),
    'key_id', 'node-key-race',
    'created_at', v_issued,
    'expires_at', v_expires
  );
  v_payload := jsonb_build_object(
    'challenge_id', v_challenge,
    'nonce', v_nonce,
    'node_id', 'NODE01-RACE',
    'workload_id', 'izakhono-one',
    'environment', 'staging',
    'release_digest', 'sha256:' || repeat('e', 64),
    'key_id', 'node-key-race',
    'key_fingerprint', repeat('3', 64),
    'statement_digest', repeat('4', 64),
    'statement', v_statement,
    'evidence', jsonb_build_object(
      'health_verified', true,
      'security_verified', true,
      'evidence_reference', 'race-observer-fixture',
      'verifier', 'fixture-observer',
      'provider_evidence_digest', repeat('5', 64)
    ),
    'verified_at', clock_timestamp()
  );
  INSERT INTO one.test_node_attestation_race_payload(id, payload)
  VALUES (1, v_payload);
END $$;
RESET ROLE;
SQL

race_command="SET ROLE service_role; SELECT one.commit_verified_node_attestation(payload) FROM one.test_node_attestation_race_payload WHERE id=1;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "$race_command" >"$first_log" 2>&1 &
first_pid=$!
sleep 0.3
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "$race_command" >"$second_log" 2>&1 &
second_pid=$!

set +e
wait "$first_pid"; first_status=$?
wait "$second_pid"; second_status=$?
set -e

if ! { { [ "$first_status" -eq 0 ] && [ "$second_status" -ne 0 ]; } || { [ "$second_status" -eq 0 ] && [ "$first_status" -ne 0 ]; }; }; then
  cat "$first_log" "$second_log"
  echo "Expected exactly one concurrent attestation commit to succeed."
  exit 1
fi

loser_log="$first_log"
if [ "$first_status" -eq 0 ]; then loser_log="$second_log"; fi
if ! grep -q "challenge_missing_expired_or_consumed" "$loser_log"; then
  cat "$first_log" "$second_log"
  echo "Losing concurrent request failed for an unexpected reason."
  exit 1
fi

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE
  v_evidence_count integer;
  v_used timestamptz;
  v_state text;
BEGIN
  SELECT count(*) INTO v_evidence_count
    FROM one.node_attestation_evidence
    WHERE challenge_id='22222222-2222-4222-8222-222222222222';
  SELECT used_at INTO v_used
    FROM one.node_attestation_challenges
    WHERE challenge_id='22222222-2222-4222-8222-222222222222';
  SELECT state INTO v_state
    FROM one.node_registry WHERE node_id='NODE01-RACE';
  IF v_evidence_count <> 1 OR v_used IS NULL OR v_state <> 'ready' THEN
    RAISE EXCEPTION 'concurrent_attestation_atomicity_invariant_failed';
  END IF;
END $$;

DROP TRIGGER test_delay_race_evidence_insert ON one.node_attestation_evidence;
DROP FUNCTION one.test_delay_race_evidence_insert();
DROP TABLE one.test_node_attestation_race_payload;
SELECT 'NODE01_POSTGRES_CONCURRENT_ATTESTATION=PASS' AS result;
SQL
