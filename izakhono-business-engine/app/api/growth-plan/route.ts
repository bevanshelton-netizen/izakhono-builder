import { NextResponse } from 'next/server';
import { dbFetch } from '@/lib/server-db';
import { requireVerifiedOwner } from '@/lib/owner-auth';

export async function POST(request: Request) {
  try {
    const auth = await requireVerifiedOwner(request);
    if (auth.response) return auth.response;

    const body = await request.json().catch(() => ({}));
    const business = String(body.business ?? 'Your business').trim().slice(0, 160);
    const goal = String(body.goal ?? 'Generate more qualified customers').trim().slice(0, 240);
    const rawBudget = Number(body.budget ?? 5000);
    if (!Number.isFinite(rawBudget) || rawBudget < 0 || rawBudget > 100000000) {
      return NextResponse.json({ ok: false, error: 'A valid monthly budget is required.' }, { status: 400 });
    }
    const budget = Math.round(rawBudget);
    const workspaceId = body.workspaceId ? String(body.workspaceId).trim() : '';
    const actions = [
      { channel: 'Website & Conversion', priority: 'high', action: 'Create a conversion-focused landing page and lead form.' },
      { channel: 'SEO Engine', priority: 'high', action: 'Publish a local-intent content cluster around the highest-value customer searches.' },
      { channel: 'Paid Growth', priority: 'high', action: `Allocate an initial paid-media test budget of R${Math.round(budget * 0.6).toLocaleString()}.` },
      { channel: 'Social Command', priority: 'medium', action: 'Create a 30-day content and engagement calendar.' },
      { channel: 'CRM & WhatsApp', priority: 'high', action: 'Capture, qualify and route every new lead into the follow-up pipeline.' },
      { channel: 'AI Operations', priority: 'medium', action: 'Run daily performance checks and surface recommended growth actions.' },
    ];

    let persistedJobId: string | undefined;
    let campaignId: string | undefined;
    if (workspaceId) {
      const owned = await dbFetch(
        `business_engine_workspaces?select=id&owner_user_id=eq.${encodeURIComponent(auth.user.id)}&id=eq.${encodeURIComponent(workspaceId)}&limit=1`,
      );
      if (!Array.isArray(owned) || !owned[0]) {
        return NextResponse.json({ ok: false, error: 'Workspace not found.' }, { status: 404 });
      }
      const campaign = await dbFetch('business_engine_campaigns?select=*', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: workspaceId,
          name: `${business} Growth Engine`,
          objective: goal,
          channels: actions.map((action) => action.channel),
          monthly_budget_cents: Math.round(budget * 100),
          status: 'planned',
          generated_plan: { goal, budget, actions },
        }),
      });
      campaignId = campaign?.[0]?.id;
      const job = await dbFetch('business_engine_jobs?select=*', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace_id: workspaceId,
          job_type: 'growth_plan',
          status: 'completed',
          priority: 20,
          payload: { business, goal, budget, owner_user_id: auth.user.id },
          result: { actions, campaignId },
          attempts: 1,
          completed_at: new Date().toISOString(),
        }),
      });
      persistedJobId = job?.[0]?.id;
    }

    return NextResponse.json({
      id: `plan_${Date.now()}`,
      business,
      goal,
      budget,
      status: 'ready',
      createdAt: new Date().toISOString(),
      campaignId,
      persistedJobId,
      actions,
    });
  } catch (error) {
    console.error('Business Engine growth plan failed', error);
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'Unable to create growth plan.' }, { status: 500 });
  }
}
