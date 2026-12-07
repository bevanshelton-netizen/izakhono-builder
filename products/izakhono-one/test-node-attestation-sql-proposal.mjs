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
assert.match(sql,/nullif\(p_key->'metadata'->>'actor_id',''\) IS NULL/,'key rotation must require an attributed FORTRESS actor');
assert.match(sql,/p_key->'metadata'->>'authorization_policy' IS DISTINCT FROM 'FORTRESS'/,'key rotation must bind its FORTRESS authorization');
assert.match(sql,/CREATE OR REPLACE FUNCTION one\.revoke_node_attestation_key\(p_key_id text, p_actor_id text\)/,'key revocation must accept an explicit actor identity');
assert.match(sql,/fortress_actor_id_required/,'key revocation must fail without an actor identity');
assert.match(sql,/REVOKE ALL ON FUNCTION one\.revoke_node_attestation_key\(text, text\) FROM PUBLIC, anon, authenticated/);
assert.match(sql,/GRANT EXECUTE ON FUNCTION one\.revoke_node_attestation_key\(text, text\) TO service_role/);
assert.match(sql,/authorization_policy','FORTRESS','authorization_action','manage'/,'key lifecycle audit events must identify the FORTRESS authorization path');
assert.match(sql,/node\.attestation\.challenge_issued/);
assert.match(sql,/provider_evidence_digest/);
assert.match(sql,/statement'->>'expires_at'/);
assert.match(sql,/node\.attestation\.verified/);

assert.match(sql,/metadata'->>'actor_id'/);
assert.match(sql,/authorization_policy','FORTRESS'/);
assert.match(sql,/FUNCTION one\\.revoke_node_attestation_key\\(p_key_id text, p_actor_id text\\)/);
assert.match(sql,/GRANT EXECUTE ON FUNCTION one\\.revoke_node_attestation_key\\(text,text\\) TO service_role/);
assert.match(sql,/p_challenge->>'created_by'/);
assert.match(sql,/'actor_id',btrim\\(p_challenge->>'created_by'\\)/);

console.log('NODE01 attestation SQL proposal structure: PASS');

assert.match(sql,/RETURN to_jsonb\(v_row\);\s*END \$\$;\s*CREATE OR REPLACE FUNCTION one\.read_node_attestation_challenge/,'challenge RPC must have a valid dollar-quoted function terminator');
assert.doesNotMatch(sql,/END \$;/,'malformed single-dollar function terminator must never be introduced');
