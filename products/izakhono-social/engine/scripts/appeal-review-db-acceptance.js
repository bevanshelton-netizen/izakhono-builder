import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { db, query } from '../src/db.js';
import { decideSafetyAppeal, submitSafetyAppeal } from '../src/safety.js';
import { newSessionToken } from '../src/security.js';


const accountIds = [];
const caseIds = [];
const appealIds = [];
const auditEventIds = [];

async function account(label, status = 'restricted') {
  const id = randomUUID();
  accountIds.push(id);
  await query(
    'insert into accounts(id,auth_subject,status) values($1,$2,$3)',
    [id, `appeal-test:${label}:${id}`, status],
  );
  await query(
    'insert into profiles(account_id,handle,display_name) values($1,$2,$3)',
    [id, `appeal_${label}_${id.replaceAll('-', '').slice(0, 12)}`, `Appeal Test ${label}`],
  );
  return id;
}

async function reviewerSession(accountId, { grant = true, canReadQueue = true, canDecide = true, expiresAt = new Date(Date.now() + 86400000), revokedAt = null } = {}) {
  const { token, tokenHash } = newSessionToken();
  await query('insert into sessions(account_id,token_hash,expires_at,revoked_at) values($1,$2,$3,$4)', [accountId, tokenHash, expiresAt, revokedAt]);
  if (grant) {
    await query(`insert into appeal_reviewers(account_id,granted_by,grant_reason,can_read_queue,can_decide) values($1,'acceptance-test','Synthetic CI reviewer grant',$2,$3)`, [accountId, canReadQueue, canDecide]);
  }
  return token;
}
async function safetyCase(accountId, label) {
  const id = randomUUID();
  caseIds.push(id);
  await query(
    `insert into moderation_cases(id,source,target_type,target_id,category,severity,state,rationale)
     values($1,'staff','account',$2,'harassment',3,'reviewing',$3)`,
    [id, accountId, `Synthetic appeal integration fixture ${label}`],
  );
  return id;
}

async function report(reporterId, targetId, label) {
  const result = await query(
    `insert into reports(reporter_id,target_type,target_id,reason,detail,status)
     values($1,'account',$2,'harassment',$3,'triaged') returning id`,
    [reporterId, targetId, `Synthetic report fixture ${label}`],
  );
  return result.rows[0].id;
}

async function enforcement(accountId, caseId, reportId, action) {
  await query(
    `insert into account_enforcements(account_id,moderation_case_id,report_id,category,action,state,rationale)
     values($1,$2,$3,'harassment',$4,'active','Synthetic appeal integration fixture')`,
    [accountId, caseId, reportId, action],
  );
}

async function appeal(accountId, caseId, label) {
  const id = randomUUID();
  appealIds.push(id);
  await query(
    'insert into appeals(id,moderation_case_id,appellant_id,statement) values($1,$2,$3,$4)',
    [id, caseId, accountId, `Synthetic appeal statement ${label}`],
  );
  return id;
}

async function scalar(sql, params = []) {
  const result = await query(sql, params);
  return result.rows[0];
}

try {
  // Reversing one case must not clear another case's report or active restriction.
  const multi = await account('multi');
  const reporterA = await account('reporter_a', 'active');
  const reporterB = await account('reporter_b', 'active');
  const caseA = await safetyCase(multi, 'scoped reversal A');
  const caseB = await safetyCase(multi, 'scoped reversal B');
  const reportA = await report(reporterA, multi, 'case A');
  const reportB = await report(reporterB, multi, 'case B');
  await enforcement(multi, caseA, reportA, 'protective_lock');
  await enforcement(multi, caseB, reportB, 'disabled');
  const appealA = await appeal(multi, caseA, 'scoped reversal');
  await assert.rejects(
    query(
      'insert into appeals(moderation_case_id,appellant_id,statement) values($1,$2,$3)',
      [caseA, multi, 'Synthetic duplicate pending appeal'],
    ),
    error => error?.code === '23505' && error?.constraint === 'appeals_one_pending_per_case_idx',
  );

  const reversed = await decideSafetyAppeal({
    appealId: appealA, action: 'reversed', reviewer: 'integration-owner', note: 'Synthetic case A was reviewed and reversed.',
  });
  assert.equal(reversed.state, 'reversed');
  assert.equal((await scalar('select status from accounts where id=$1', [multi])).status, 'restricted');
  assert.equal((await scalar('select status from reports where id=$1', [reportA])).status, 'dismissed');
  assert.equal((await scalar('select status from reports where id=$1', [reportB])).status, 'triaged');
  assert.equal((await scalar('select state from account_enforcements where moderation_case_id=$1', [caseA])).state, 'reversed');
  assert.equal((await scalar('select state from account_enforcements where moderation_case_id=$1', [caseB])).state, 'active');
  assert.equal((await scalar('select state from moderation_cases where id=$1', [caseA])).state, 'cleared');

  // A reversal restores a restricted account only when no other active disabling enforcement remains.
  const restore = await account('restore');
  const restoreCase = await safetyCase(restore, 'full restoration');
  const restoreReport = await report(reporterA, restore, 'full restoration');
  await enforcement(restore, restoreCase, restoreReport, 'protective_lock');
  const restoreAppeal = await appeal(restore, restoreCase, 'full restoration');
  await decideSafetyAppeal({
    appealId: restoreAppeal, action: 'reversed', reviewer: 'integration-owner', note: 'Synthetic restriction was not supported.',
  });
  assert.equal((await scalar('select status from accounts where id=$1', [restore])).status, 'active');

  // The actual migration must stop with an actionable error if legacy duplicate pending appeals exist.
  const migrationAccount = await account('migration_preflight');
  const migrationCase = await safetyCase(migrationAccount, 'migration preflight');
  const migrationClient = await db.connect();
  try {
    await migrationClient.query('begin');
    await migrationClient.query('drop index appeals_one_pending_per_case_idx');
    await migrationClient.query(
      'insert into appeals(moderation_case_id,appellant_id,statement) values($1,$2,$3),($1,$2,$4)',
      [migrationCase, migrationAccount, 'Synthetic pending appeal one', 'Synthetic pending appeal two'],
    );
    await migrationClient.query('savepoint appeal_migration_preflight');
    let blockedByPreflight = false;
    try {
      const migrationSql = await readFile(new URL('../../db/0011_appeal_review.sql', import.meta.url), 'utf8');
      await migrationClient.query(migrationSql);
    } catch (error) {
      blockedByPreflight = /duplicate pending appeals exist/.test(String(error?.message || ''));
      await migrationClient.query('rollback to savepoint appeal_migration_preflight');
    }
    assert.equal(blockedByPreflight, true);
    await migrationClient.query('rollback');
  } finally {
    migrationClient.release();
  }

  // Concurrent decisions serialize on the appeal row: exactly one decision wins.
  const concurrent = await account('concurrent');
  const concurrentCase = await safetyCase(concurrent, 'concurrent decision');
  const concurrentAppeal = await appeal(concurrent, concurrentCase, 'concurrent decision');
  const decisions = await Promise.all([
    decideSafetyAppeal({ appealId: concurrentAppeal, action: 'upheld', reviewer: 'integration-owner', note: 'Synthetic upheld decision.' }),
    decideSafetyAppeal({ appealId: concurrentAppeal, action: 'reversed', reviewer: 'integration-owner', note: 'Synthetic reversed decision.' }),
  ]);
  assert.equal(decisions.filter(item => !item.error && !item.conflict && (item.state === 'upheld' || item.state === 'reversed')).length, 1);
  assert.equal(decisions.filter(item => item.conflict === true).length, 1);

  // Concurrent reversals across separate cases for one account must not leave a stale restriction.
  const shared = await account('shared_concurrent');
  const sharedCaseA = await safetyCase(shared, 'shared concurrent A');
  const sharedCaseB = await safetyCase(shared, 'shared concurrent B');
  const sharedReportA = await report(reporterA, shared, 'shared concurrent A');
  const sharedReportB = await report(reporterB, shared, 'shared concurrent B');
  await enforcement(shared, sharedCaseA, sharedReportA, 'protective_lock');
  await enforcement(shared, sharedCaseB, sharedReportB, 'protective_lock');
  const sharedAppealA = await appeal(shared, sharedCaseA, 'shared concurrent A');
  const sharedAppealB = await appeal(shared, sharedCaseB, 'shared concurrent B');
  const sharedDecisions = await Promise.all([
    decideSafetyAppeal({ appealId: sharedAppealA, action: 'reversed', reviewer: 'integration-owner', note: 'Synthetic reversal A.' }),
    decideSafetyAppeal({ appealId: sharedAppealB, action: 'reversed', reviewer: 'integration-owner', note: 'Synthetic reversal B.' }),
  ]);
  assert.ok(sharedDecisions.every(item => item.state === 'reversed'));
  assert.equal((await scalar('select status from accounts where id=$1', [shared])).status, 'active');
  assert.equal((await scalar("select count(*)::int as count from account_enforcements where account_id=$1 and state='active' and action in ('protective_lock','disabled')", [shared])).count, 0);

  // Appeal submission and its audit event are committed atomically.
  const submitter = await account('submitter');
  const submitCase = await safetyCase(submitter, 'atomic appeal submission');
  await enforcement(submitter, submitCase, null, 'protective_lock');
  const submitted = await submitSafetyAppeal({
    accountId: submitter,
    caseId: submitCase,
    statement: 'Synthetic appeal submission audit transaction test.',
  });
  assert.ok(submitted.appeal?.id);
  assert.equal((await scalar(
    "select count(*)::int as count from audit_events where event_type='safety.appeal_submitted' and target_id=$1 and detail->>'appealId'=$2",
    [submitter, submitted.appeal.id],
  )).count, 1);
  const deniedSubmit = await submitSafetyAppeal({
    accountId: submitter,
    caseId: randomUUID(),
    statement: 'This case is not owned by the account.',
  });
  assert.equal(deniedSubmit.error, 'Safety case not found for this account');

  // Appeal routes require an active individual CONNECTA session plus a server-side reviewer grant.
  const base = 'http://127.0.0.1:4100';
  const unauthenticated = await fetch(`${base}/v1/admin/appeals`);
  assert.equal(unauthenticated.status, 401);

  const reviewerId = await account('reviewer_a', 'active');
  const reviewerToken = await reviewerSession(reviewerId);
  const reviewerBId = await account('reviewer_b', 'active');
  const reviewerBToken = await reviewerSession(reviewerBId);
  const ordinaryUserId = await account('ordinary_user', 'active');
  const ordinaryUserToken = await reviewerSession(ordinaryUserId, { grant: false });
  const revokedReviewerId = await account('revoked_reviewer', 'active');
  const revokedReviewerToken = await reviewerSession(revokedReviewerId);
  await query('update appeal_reviewers set revoked_at=now(),revoked_by=$2,revocation_reason=$3 where account_id=$1',
    [revokedReviewerId, 'acceptance-test', 'Reviewer access revoked']);
  const expiredReviewerId = await account('expired_reviewer', 'active');
  const expiredReviewerToken = await reviewerSession(expiredReviewerId, { expiresAt: new Date(Date.now() - 60000) });
  const revokedSessionId = await account('revoked_session', 'active');
  const revokedSessionToken = await reviewerSession(revokedSessionId, { revokedAt: new Date() });

  const corsControl = await fetch(`${base}/health`, { headers: { origin: 'http://localhost:3000' } });
  assert.equal(corsControl.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  const sharedOwnerKeyOnly = await fetch(`${base}/v1/admin/appeals`, {
    headers: { origin: 'http://localhost:3000', 'x-connecta-owner-key': process.env.CONNECTA_OWNER_KEY || 'legacy-shared-key-probe' },
  });
  assert.equal(sharedOwnerKeyOnly.status, 401);
  assert.equal(sharedOwnerKeyOnly.headers.get('access-control-allow-origin'), null);
  const deniedOrdinaryUser = await fetch(`${base}/v1/admin/appeals`, { headers: { authorization: `Bearer ${ordinaryUserToken}` } });
  assert.equal(deniedOrdinaryUser.status, 403);
  const deniedRevokedGrant = await fetch(`${base}/v1/admin/appeals`, { headers: { authorization: `Bearer ${revokedReviewerToken}` } });
  assert.equal(deniedRevokedGrant.status, 403);
  const deniedExpiredSession = await fetch(`${base}/v1/admin/appeals`, { headers: { authorization: `Bearer ${expiredReviewerToken}` } });
  assert.equal(deniedExpiredSession.status, 401);
  const deniedRevokedSession = await fetch(`${base}/v1/admin/appeals`, { headers: { authorization: `Bearer ${revokedSessionToken}` } });
  assert.equal(deniedRevokedSession.status, 401);

  const authorized = await fetch(`${base}/v1/admin/appeals?limit=10`, {
    headers: { authorization: `Bearer ${reviewerToken}` },
  });
  assert.equal(authorized.status, 200);
  const queue = await authorized.json();
  assert.equal(queue.ok, true);
  assert.ok(Array.isArray(queue.appeals));
  const queueAudit = await scalar(
    `select id,actor_subject,detail from audit_events where event_type='safety.appeal_queue_viewed' and target_type='appeal_queue' order by id desc limit 1`,
  );
  assert.equal(queueAudit.actor_subject, reviewerId);
  assert.equal(queueAudit.detail.limit, 10);
  assert.equal(queueAudit.detail.offset, 0);
  auditEventIds.push(queueAudit.id);
  const reviewerBQueue = await fetch(`${base}/v1/admin/appeals?limit=10`, { headers: { authorization: `Bearer ${reviewerBToken}` } });
  assert.equal(reviewerBQueue.status, 200);
  const reviewerBQueueAudit = await scalar(`select id,actor_subject from audit_events where event_type='safety.appeal_queue_viewed' and target_type='appeal_queue' order by id desc limit 1`);
  assert.equal(reviewerBQueueAudit.actor_subject, reviewerBId);
  assert.notEqual(reviewerBQueueAudit.actor_subject, queueAudit.actor_subject);
  auditEventIds.push(reviewerBQueueAudit.id);

  const routeAccount = await account('route');
  const routeCase = await safetyCase(routeAccount, 'reviewer route decision');
  const routeAppeal = await appeal(routeAccount, routeCase, 'reviewer route decision');
  const deniedDecision = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'upheld', note: 'Unauthorized synthetic decision.' }),
  });
  assert.equal(deniedDecision.status, 401);
  const reviewerDecision = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${reviewerToken}`, 'x-connecta-reviewer-id': ordinaryUserId },
    body: JSON.stringify({ action: 'upheld', note: 'Synthetic individually authenticated reviewer decision.', reviewer: ordinaryUserId }),
  });
  assert.equal(reviewerDecision.status, 200);
  assert.equal((await reviewerDecision.json()).state, 'upheld');
  assert.equal((await scalar("select actor_subject from audit_events where event_type='safety.appeal_decided' and target_id=$1 order by created_at desc limit 1", [routeAppeal])).actor_subject, reviewerId);
  assert.equal((await scalar('select reviewer_subject from appeals where id=$1', [routeAppeal])).reviewer_subject, reviewerId);
  assert.equal((await scalar('select reviewer_subject from moderation_cases where id=$1', [routeCase])).reviewer_subject, reviewerId);
  const routeAccountB = await account('route_reviewer_b');
  const routeCaseB = await safetyCase(routeAccountB, 'reviewer B route decision');
  const routeAppealB = await appeal(routeAccountB, routeCaseB, 'reviewer B route decision');
  const reviewerBDecision = await fetch(`${base}/v1/admin/appeals/${routeAppealB}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${reviewerBToken}` },
    body: JSON.stringify({ action: 'upheld', note: 'Synthetic reviewer B decision.' }),
  });
  assert.equal(reviewerBDecision.status, 200);
  assert.equal((await scalar("select actor_subject from audit_events where event_type='safety.appeal_decided' and target_id=$1 order by created_at desc limit 1", [routeAppealB])).actor_subject, reviewerBId);
  assert.notEqual((await scalar("select actor_subject from audit_events where event_type='safety.appeal_decided' and target_id=$1 order by created_at desc limit 1", [routeAppealB])).actor_subject, reviewerId);
  const readOnlyReviewerId = await account('read_only_reviewer', 'active');
  const readOnlyReviewerToken = await reviewerSession(readOnlyReviewerId, { canReadQueue: true, canDecide: false });
  const readOnlyQueue = await fetch(`${base}/v1/admin/appeals`, { headers: { authorization: `Bearer ${readOnlyReviewerToken}` } });
  assert.equal(readOnlyQueue.status, 200);
  const readOnlyDecision = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${readOnlyReviewerToken}` },
    body: JSON.stringify({ action: 'upheld', note: 'Read-only reviewer must not decide.' }),
  });
  assert.equal(readOnlyDecision.status, 403);
  // Invalid sessions are throttled by peer; authenticated reviewer budgets remain independent.
  await query("delete from rate_limit_buckets where bucket_key like 'appeal-review-auth-failure:appeal-queue:%'");
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch(`${base}/v1/admin/appeals`);
    assert.equal(response.status, 401);
  }
  const queueLimited = await fetch(`${base}/v1/admin/appeals`);
  assert.equal(queueLimited.status, 429);
  const ownerQueueAfterFailures = await fetch(`${base}/v1/admin/appeals?limit=10`, {
    headers: { authorization: `Bearer ${reviewerToken}` },
  });
  assert.equal(ownerQueueAfterFailures.status, 200);

  await query("delete from rate_limit_buckets where bucket_key like 'appeal-review-auth-failure:appeal-decision:%'");
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'upheld', note: 'Synthetic rate-limit probe.' }),
    });
    assert.equal(response.status, 401);
  }
  const decisionLimited = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'upheld', note: 'Synthetic rate-limit probe.' }),
  });
  assert.equal(decisionLimited.status, 429);
  const ownerDecisionAfterFailures = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${reviewerToken}` },
    body: JSON.stringify({ action: 'upheld', note: 'Authenticated reviewer remains available after invalid-session throttling.' }),
  });
  assert.equal(ownerDecisionAfterFailures.status, 409);

  console.log('[PASS] appeal DB integration: scoped reversal, retained restrictions, restoration, concurrent decisions, individual reviewer authorization/revocation, identity-bound audit attribution and reviewer rate limits.');
} finally {
  await query("delete from rate_limit_buckets where bucket_key like 'appeal-review:%' or bucket_key like 'appeal-review-auth-failure:%' or bucket_key like 'appeal-review-access-denied:%'");
  if (auditEventIds.length) await query('delete from audit_events where id = any($1::bigint[])', [auditEventIds]);
  if (appealIds.length || accountIds.length) await query('delete from audit_events where target_id = any($1::uuid[])', [[...appealIds, ...accountIds]]);
  if (caseIds.length) await query('delete from moderation_cases where id = any($1::uuid[])', [caseIds]);
  if (accountIds.length) await query('delete from accounts where id = any($1::uuid[])', [accountIds]);
  await db.end();
}
