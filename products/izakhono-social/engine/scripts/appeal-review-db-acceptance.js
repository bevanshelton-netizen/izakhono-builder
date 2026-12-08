import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { db, query } from '../src/db.js';
import { decideSafetyAppeal, submitSafetyAppeal } from '../src/safety.js';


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
    appealId: appealA, action: 'reversed', reviewer: 'https://fortress.izakhono.internal|integration-subject-123', note: 'Synthetic case A was reviewed and reversed.',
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
    appealId: restoreAppeal, action: 'reversed', reviewer: 'https://fortress.izakhono.internal|integration-subject-123', note: 'Synthetic restriction was not supported.',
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
    decideSafetyAppeal({ appealId: concurrentAppeal, action: 'upheld', reviewer: 'https://fortress.izakhono.internal|integration-subject-123', note: 'Synthetic upheld decision.' }),
    decideSafetyAppeal({ appealId: concurrentAppeal, action: 'reversed', reviewer: 'https://fortress.izakhono.internal|integration-subject-123', note: 'Synthetic reversed decision.' }),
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
    decideSafetyAppeal({ appealId: sharedAppealA, action: 'reversed', reviewer: 'https://fortress.izakhono.internal|integration-subject-123', note: 'Synthetic reversal A.' }),
    decideSafetyAppeal({ appealId: sharedAppealB, action: 'reversed', reviewer: 'https://fortress.izakhono.internal|integration-subject-123', note: 'Synthetic reversal B.' }),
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

  // Reviewer routes now trust only FORTRESS OIDC access tokens with dedicated audience,
  // fresh OTP assurance and per-principal scope grants. Local CONNECTA sessions are never accepted.
  const base = 'http://127.0.0.1:4100';
  const unauthenticated = await fetch(`${base}/v1/admin/appeals`);
  assert.equal(unauthenticated.status, 401);
  const loginStart = await fetch(`${base}/v1/admin/appeals/auth/start?permission=read`, { redirect: 'manual' });
  if (!process.env.FORTRESS_OIDC_ISSUER || !process.env.FORTRESS_OIDC_AUDIENCE || !process.env.FORTRESS_OIDC_CLIENT_ID || !process.env.FORTRESS_OIDC_CLIENT_SECRET || !process.env.FORTRESS_OIDC_REDIRECT_URI || !process.env.CONNECTA_OIDC_STATE_SECRET) {
    assert.equal(loginStart.status, 503, 'OIDC login fails closed until the trusted provider/client are configured');
  }
  assert.equal(loginStart.headers.get('access-control-allow-origin'), null);
  const callbackWithoutState = await fetch(`${base}/v1/admin/appeals/auth/callback?code=synthetic&state=missing`, { redirect: 'manual' });
  if (!process.env.FORTRESS_OIDC_ISSUER || !process.env.FORTRESS_OIDC_CLIENT_ID || !process.env.FORTRESS_OIDC_CLIENT_SECRET) {
    assert.equal(callbackWithoutState.status, 503);
  }
  const logoutWithoutCsrf = await fetch(`${base}/v1/admin/appeals/auth/logout`, {
    method: 'POST',
    headers: { origin: 'http://localhost:3000' },
  });
  assert.equal(logoutWithoutCsrf.status, 403);


  const corsControl = await fetch(`${base}/health`, { headers: { origin: 'http://localhost:3000' } });
  assert.equal(corsControl.headers.get('access-control-allow-origin'), 'http://localhost:3000');
  const sharedOwnerKeyOnly = await fetch(`${base}/v1/admin/appeals`, {
    headers: { origin: 'http://localhost:3000', 'x-connecta-owner-key': process.env.CONNECTA_OWNER_KEY || 'legacy-shared-key-probe' },
  });
  assert.equal(sharedOwnerKeyOnly.status, 401);
  assert.equal(sharedOwnerKeyOnly.headers.get('access-control-allow-origin'), null);

  const legacyLocalSession = 'legacy-connecta-local-session-token-that-must-never-authorize-review';
  const localSessionQueue = await fetch(`${base}/v1/admin/appeals`, {
    headers: { authorization: `Bearer ${legacyLocalSession}` },
  });
  assert.ok([401, 503].includes(localSessionQueue.status));
  const localSessionDecision = await fetch(`${base}/v1/admin/appeals/${randomUUID()}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${legacyLocalSession}` },
    body: JSON.stringify({ action: 'upheld', note: 'Legacy local session must not authorize a decision.' }),
  });
  assert.ok([401, 503].includes(localSessionDecision.status));

  // The persisted reviewer identity is the immutable issuer + subject pair supplied only
  // after successful FORTRESS signature/claim/scope validation by the route guard.
  const routeAccount = await account('route');
  const routeCase = await safetyCase(routeAccount, 'FORTRESS subject audit attribution');
  const routeAppeal = await appeal(routeAccount, routeCase, 'FORTRESS subject audit attribution');
  const fortressSubject = 'https://fortress.izakhono.internal|integration-subject-123';
  const directDecision = await decideSafetyAppeal({
    appealId: routeAppeal,
    action: 'upheld',
    reviewer: fortressSubject,
    note: 'Synthetic FORTRESS issuer and immutable subject attribution test.',
  });
  assert.equal(directDecision.state, 'upheld');
  assert.equal((await scalar("select actor_subject from audit_events where event_type='safety.appeal_decided' and target_id=$1 order by created_at desc limit 1", [routeAppeal])).actor_subject, fortressSubject);
  assert.equal((await scalar('select reviewer_subject from appeals where id=$1', [routeAppeal])).reviewer_subject, fortressSubject);
  assert.equal((await scalar('select reviewer_subject from moderation_cases where id=$1', [routeCase])).reviewer_subject, fortressSubject);

  // Invalid/missing credentials are throttled by peer. The shared owner key and local
  // CONNECTA session do not become a fallback when FORTRESS is unavailable.
  await query("delete from rate_limit_buckets where bucket_key like 'appeal-review-auth-failure:appeal-queue:%'");
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch(`${base}/v1/admin/appeals`);
    assert.equal(response.status, 401);
  }
  const queueLimited = await fetch(`${base}/v1/admin/appeals`);
  assert.equal(queueLimited.status, 429);
  await query("delete from rate_limit_buckets where bucket_key like 'appeal-review-auth-failure:appeal-decision:%'");
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'upheld', note: 'Synthetic invalid-credential rate-limit probe.' }),
    });
    assert.equal(response.status, 401);
  }
  const decisionLimited = await fetch(`${base}/v1/admin/appeals/${routeAppeal}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'upheld', note: 'Synthetic invalid-credential rate-limit probe.' }),
  });
  assert.equal(decisionLimited.status, 429);
  console.log('[PASS] appeal DB integration: scoped reversal, retained restrictions, restoration, concurrent decisions, FORTRESS subject-bound audit attribution, local-session rejection and invalid-credential rate limits.');
} finally {
  await query("delete from rate_limit_buckets where bucket_key like 'appeal-review:%' or bucket_key like 'appeal-review-auth-failure:%' or bucket_key like 'appeal-review-access-denied:%'");
  if (appealIds.length || accountIds.length) await query('delete from audit_events where target_id = any($1::uuid[])', [[...appealIds, ...accountIds]]);
  if (caseIds.length) await query('delete from moderation_cases where id = any($1::uuid[])', [caseIds]);
  if (accountIds.length) await query('delete from accounts where id = any($1::uuid[])', [accountIds]);
  await db.end();
}
