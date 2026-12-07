import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql=await readFile(new URL('./database-proposals/node-attestation-persistence.sql',import.meta.url),'utf8');
assert.equal((sql.match(/CREATE OR REPLACE FUNCTION one\.commit_verified_node_attestation\(/g)||[]).length,1,'attestation commit function must be defined exactly once');
assert.equal((sql.match(/-- Production promotion gate:/g)||[]).length,1,'proposal must have one terminal promotion gate');
assert.match(sql,/v_challenge\.node_id IS DISTINCT FROM v_node_id[\s\S]*v_challenge\.workload_id IS DISTINCT FROM p_attestation->>'workload_id'[\s\S]*v_challenge\.environment IS DISTINCT FROM p_attestation->>'environment'/);
assert.match(sql,/FOR UPDATE[\s\S]*UPDATE one\.node_attestation_challenges SET used_at=now\(\)[\s\S]*INSERT INTO one\.node_attestation_evidence[\s\S]*UPDATE one\.node_registry[\s\S]*INSERT INTO one\.node_events/);
assert.match(sql,/REVOKE ALL ON FUNCTION one\.commit_verified_node_attestation\(jsonb\) FROM PUBLIC, anon, authenticated/);
assert.match(sql,/GRANT EXECUTE ON FUNCTION one\.commit_verified_node_attestation\(jsonb\) TO service_role/);
assert.match(sql,/node\.attestation\.key_enrolled/);
assert.match(sql,/node\.attestation\.key_rotated/);
assert.match(sql,/node\.attestation\.challenge_issued/);
assert.match(sql,/provider_evidence_digest/);
assert.match(sql,/statement'->>'expires_at'/);
assert.match(sql,/node\.attestation\.verified/);

assert.match(sql,/CREATE OR REPLACE FUNCTION one\\.is_auth_session_active\\(p_session_id uuid, p_user_id uuid, p_idle_timeout_seconds integer DEFAULT 0\\)[\\s\\S]*RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER[\\s\\S]*FROM auth\\.sessions AS s[\\s\\S]*s\\.id = p_session_id[\\s\\S]*s\\.user_id = p_user_id[\\s\\S]*s\\.not_after/);
assert.match(sql,/REVOKE ALL ON FUNCTION one\\.is_auth_session_active\\(uuid,uuid,integer\\) FROM PUBLIC, anon, authenticated/);
assert.match(sql,/GRANT EXECUTE ON FUNCTION one\\.is_auth_session_active\\(uuid,uuid,integer\\) TO service_role/);
assert.match(sql,/migration_role_must_have_auth_sessions_select_for_session_check/);
console.log('NODE01 attestation SQL proposal structure: PASS');

assert.match(sql,/RETURN to_jsonb\(v_row\);\s*END \$\$;\s*CREATE OR REPLACE FUNCTION one\.read_node_attestation_challenge/,'challenge RPC must have a valid dollar-quoted function terminator');
assert.doesNotMatch(sql,/END \$;/,'malformed single-dollar function terminator must never be introduced');
