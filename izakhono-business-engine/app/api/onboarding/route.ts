import { NextResponse } from 'next/server';
import { dbFetch, slugify } from '@/lib/server-db';
import { requireVerifiedOwner } from '@/lib/owner-auth';

export async function POST(request: Request) {
  try {
    const auth = await requireVerifiedOwner(request);
    if (auth.response) return auth.response;

    const body = await request.json().catch(() => ({}));
    const businessName = String(body?.businessName || '').trim();
    const requestedEmail = String(body?.email || '').trim().toLowerCase();
    if (businessName.length < 2) {
      return NextResponse.json({ ok: false, error: 'Business name is required.' }, { status: 400 });
    }
    if (requestedEmail && requestedEmail !== auth.user.email) {
      return NextResponse.json({ ok: false, error: 'business_email_must_match_verified_owner' }, { status: 403 });
    }

    const businessEmail = auth.user.email;
    const ownerUserId = auth.user.id;
    const existing = await dbFetch(
      `business_engine_workspaces?select=id,slug&owner_user_id=eq.${encodeURIComponent(ownerUserId)}&business_email=eq.${encodeURIComponent(businessEmail)}&limit=1`,
    );
    let workspace = existing?.[0];
    if (!workspace) {
      const created = await dbFetch('business_engine_workspaces?select=*', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          business_name: businessName,
          business_email: businessEmail,
          slug: slugify(businessName) + '-' + crypto.randomUUID().slice(0, 8),
          owner_user_id: ownerUserId,
        }),
      });
      workspace = created?.[0];
    }
    if (!workspace?.id) throw new Error('Workspace creation did not return an identifier.');

    const jobRows = await dbFetch('business_engine_jobs?select=*', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace_id: workspace.id,
        job_type: 'onboarding',
        status: 'queued',
        priority: 10,
        payload: { businessName, businessEmail },
      }),
    });
    const jobId = jobRows?.[0]?.id;
    if (jobId) {
      const now = new Date().toISOString();
      await dbFetch('business_engine_job_steps', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify([
          { job_id: jobId, step_key: 'identity', title: 'Create business identity', status: 'completed', completed_at: now },
          { job_id: jobId, step_key: 'workspace', title: 'Activate growth workspace', status: 'completed', completed_at: now },
          { job_id: jobId, step_key: 'provisioning', title: 'Queue infrastructure provisioning', status: 'queued' },
          { job_id: jobId, step_key: 'growth', title: 'Prepare growth configuration', status: 'queued' },
        ]),
      });
    }
    return NextResponse.json({ ok: true, workspaceId: workspace.id, jobId, status: 'onboarding' });
  } catch (error) {
    console.error('Business Engine onboarding failed', error);
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'Unable to activate workspace.' }, { status: 500 });
  }
}
