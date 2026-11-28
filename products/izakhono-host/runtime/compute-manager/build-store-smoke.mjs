import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import { createPostgresBuildStore } from '../build-boundary/postgres-build-store.mjs';

const {Pool}=pg;
if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL is required for the PostgreSQL build-store integration test');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
const store=createPostgresBuildStore(pool);
const requestId='ci_'+crypto.randomUUID();
const jti=crypto.randomUUID();
const expiresAt=new Date(Date.now()+60_000).toISOString();
try{
  await store.initialize();
  const record={jti,expires_at:expiresAt,project_id:'IZK-HOST-001',source_commit_sha:'a'.repeat(40),source_policy_id:'source-pinned-v1',source_policy_digest:'sha256:'+'c'.repeat(64)};
  const event={action:'build.authorization_issued',request_id:requestId,jti,at:new Date().toISOString()};
  assert.equal(await store.authorizeOnce(requestId,record,event),true,'first authorization claim must succeed');
  const persisted=await pool.query('SELECT source_policy_id,source_policy_digest FROM izakhono_build_authorizations WHERE request_id=$1',[requestId]);
  assert.equal(persisted.rows[0]?.source_policy_id,'source-pinned-v1','source policy ID must persist with the authorization');
  assert.equal(persisted.rows[0]?.source_policy_digest,'sha256:'+'c'.repeat(64),'source policy digest must persist with the authorization');
  assert.equal(await store.authorizeOnce(requestId,record,event),false,'duplicate request ID must be rejected');
  assert.equal(await store.consumeJti(jti,expiresAt,{action:'build.authorization_redeemed',request_id:requestId,jti}),true,'first token redemption must succeed');
  assert.equal(await store.consumeJti(jti,expiresAt,{action:'build.authorization_redeemed',request_id:requestId,jti}),false,'duplicate token redemption must be rejected');
  const audit=await pool.query('SELECT event FROM izakhono_build_audit WHERE event->>\'request_id\'=$1',[requestId]);
  assert.equal(audit.rowCount,2,'authorization and redemption must each have one audit event');
  const redemptionAudit=await pool.query('SELECT event FROM izakhono_build_audit WHERE event->>\'jti\'=$1',[jti]);
  assert.equal(redemptionAudit.rowCount,2,'authorization and redemption must each have an audit event');
  const concurrentId='ci_'+crypto.randomUUID(),concurrentJti=crypto.randomUUID();
  const concurrentRecord={...record,jti:concurrentJti};
  const concurrentResults=await Promise.all([
    store.authorizeOnce(concurrentId,concurrentRecord,{action:'build.authorization_issued',request_id:concurrentId,jti:concurrentJti}),
    store.authorizeOnce(concurrentId,concurrentRecord,{action:'build.authorization_issued',request_id:concurrentId,jti:concurrentJti})
  ]);
  assert.equal(concurrentResults.filter(Boolean).length,1,'concurrent duplicate request claims must have one winner');
  const redemptionResults=await Promise.all([
    store.consumeJti(concurrentJti,expiresAt,{action:'build.authorization_redeemed',request_id:concurrentId,jti:concurrentJti}),
    store.consumeJti(concurrentJti,expiresAt,{action:'build.authorization_redeemed',request_id:concurrentId,jti:concurrentJti})
  ]);
  assert.equal(redemptionResults.filter(Boolean).length,1,'concurrent duplicate token redemptions must have one winner');
  const pruned=await store.pruneExpired(new Date(Date.now()+120_000));
  assert.equal(pruned.authorizations,0,'request-ID tombstones must never be pruned by expiry cleanup');
  assert.ok(pruned.redemptions>=1,'expired redemption should be prunable');
  const tombstone=await pool.query('SELECT request_id FROM izakhono_build_authorizations WHERE request_id=$1',[requestId]);
  assert.equal(tombstone.rowCount,1,'expired request ID must remain reserved against replay');
  console.log('[PASS] PostgreSQL build store: atomic request claim + audit, single-use JTI redemption, unique replay rejection and expiry cleanup.');
}finally{await pool.end()}
