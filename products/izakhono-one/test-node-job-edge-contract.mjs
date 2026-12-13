import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const edge=await readFile(new URL('./supabase/functions/izakhono-one-api/index.ts',import.meta.url),'utf8');
const migration=await readFile(new URL('../../supabase/migrations/20261213123136_node_execution_jobs.sql',import.meta.url),'utf8');
const rpcMigration=await readFile(new URL('../../supabase/migrations/20261213140700_node_execution_jobs_private_rpc.sql',import.meta.url),'utf8');
for(const marker of [
 'async function nodeJobsDb','async function nodeJobsControl','job_audit_persistence_failed',
 'job.approval_authorized','job.cancel_requested','node_agent_credentials','node.agent_credential.rotation_requested','node.agent_credential.revocation_requested','agent-token','agent-token/revoke','parts[4]==="claim"','parts[5]==="complete"',
 'security_attestation_incomplete','owner_attested_not_independently_verified',
 'node_jobs?select=id,node_id,task,status','rpc/claim_node_job','rpc/finish_node_job','iz_one_node_jobs_control','node_authentication_required','job_lease_invalid_or_expired'
]) assert.ok(edge.includes(marker),'Edge Function contract missing '+marker);
for(const marker of [
 'create table if not exists one.node_jobs','create table if not exists one.node_job_events',
 'alter table one.node_jobs enable row level security','alter table one.node_job_events enable row level security',
 'revoke all on one.node_jobs from anon, authenticated','security invoker',
 'for update skip locked','lease_expires_at > now()','finish_node_job'
]) assert.ok(migration.toLowerCase().includes(marker.toLowerCase()),'job migration contract missing '+marker);
assert.ok(!/security definer/i.test(migration),'job RPCs must not bypass RLS');
for(const marker of ['public.iz_one_node_jobs_control','security invoker','current_user <> \'service_role\'','revoke all on function public.iz_one_node_jobs_control','grant execute on function public.iz_one_node_jobs_control','job_create','job_approve','job_cancel','job_claim','job_finish','agent_credential_rotate','agent_credential_revoke']) assert.ok(rpcMigration.toLowerCase().includes(marker.toLowerCase()),'private RPC bridge missing '+marker);
assert.ok(!/security definer/i.test(rpcMigration),'private RPC bridge must not bypass RLS');
console.log('NODE_JOB_EDGE_AND_MIGRATION_CONTRACT_TEST=PASS');
