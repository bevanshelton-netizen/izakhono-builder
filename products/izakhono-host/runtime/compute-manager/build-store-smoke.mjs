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
  const record={jti,expires_at:expiresAt,project_id:'IZK-HOST-001',source_commit_sha:'a'.repeat(40)};
  const event={action:'build.authorization_issued',request_id:requestId,at:new Date().toISOString()};
  assert.equal(await store.authorizeOnce(requestId,record,event),true,'first authorization claim must succeed');
  assert.equal(await store.authorizeOnce(requestId,record,event),false,'duplicate request ID must be rejected');
  assert.equal(await store.consumeJti(jti,expiresAt,{action:'build.authorization_redeemed',request_id:requestId,jti}),true,'first token redemption must succeed');
  assert.equal(await store.consumeJti(jti,expiresAt,{action:'build.authorization_redeemed',request_id:requestId,jti}),false,'duplicate token redemption must be rejected');
  const audit=await pool.query('SELECT event FROM izakhono_build_audit WHERE event->>\'request_id\'=$1',[requestId]);
  assert.equal(audit.rowCount,1,'authorization and audit must commit together exactly once');
  const redemptionAudit=await pool.query('SELECT event FROM izakhono_build_audit WHERE event->>\'jti\'=$1',[jti]);
  assert.equal(redemptionAudit.rowCount,2,'authorization and redemption must each have an audit event');
  const pruned=await store.pruneExpired(new Date(Date.now()+120_000));
  assert.ok(pruned.authorizations>=1,'expired authorization should be prunable');
  assert.ok(pruned.redemptions>=1,'expired redemption should be prunable');
  console.log('[PASS] PostgreSQL build store: atomic request claim + audit, single-use JTI redemption, unique replay rejection and expiry cleanup.');
}finally{await pool.end()}
