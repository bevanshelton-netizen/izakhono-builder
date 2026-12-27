#!/usr/bin/env bash
set -euo pipefail

# Use a dedicated key for the race test. Earlier integration checks may revoke
# the initial test key; concurrency must test challenge serialization, not key state.
psql -v ON_ERROR_STOP=1 -c "SET ROLE service_role; SELECT one.enroll_node_attestation_key(jsonb_build_object(
  'key_id','test-key-concurrent','node_id','NODE01','algorithm','Ed25519',
  'public_key_pem','-----BEGIN PUBLIC KEY----- test-only -----END PUBLIC KEY-----',
  'fingerprint',repeat('9',64)
));"

sql="SET ROLE service_role; SELECT one.commit_verified_node_attestation(jsonb_build_object(
  'challenge_id','10000000-0000-4000-8000-000000000003','node_id','NODE01',
  'key_id','test-key-concurrent','key_fingerprint',repeat('9',64),
  'workload_id','test-workload','environment','test',
  'release_digest','sha256:'||repeat('f',64),'nonce','nonce-concurrent-1',
  'statement_digest',repeat('f',64),'statement',jsonb_build_object('test','concurrent'),
  'evidence',jsonb_build_object('health_verified',true,'security_verified',true),
  'verified_at',now()
));"

set +e
psql -v ON_ERROR_STOP=1 -c "$sql" > /tmp/node01-attestation-race-1.log 2>&1 &
pid1=$!
psql -v ON_ERROR_STOP=1 -c "$sql" > /tmp/node01-attestation-race-2.log 2>&1 &
pid2=$!
wait "$pid1"; status1=$?
wait "$pid2"; status2=$?
set -e

if { [ "$status1" -eq 0 ] && [ "$status2" -ne 0 ]; } || { [ "$status1" -ne 0 ] && [ "$status2" -eq 0 ]; }; then
  echo "PASS: exactly one concurrent attestation consumed the challenge"
  psql -v ON_ERROR_STOP=1 -c "SET ROLE service_role; SELECT one.revoke_node_attestation_key('test-key-concurrent');"
  revoked=$(psql -v ON_ERROR_STOP=1 -qAt -c "SET ROLE service_role; SELECT one.get_active_node_attestation_key('NODE01','test-key-concurrent') IS NULL;")
  if [ "$revoked" != "t" ]; then
    echo "FAIL: revoked key is still returned as active"
    exit 1
  fi
  echo "PASS: revoked key is no longer returned as active"
  exit 0
fi

echo "FAIL: expected exactly one successful concurrent attestation (statuses: $status1, $status2)"
cat /tmp/node01-attestation-race-1.log
cat /tmp/node01-attestation-race-2.log
exit 1
