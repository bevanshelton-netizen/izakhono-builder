import { NextResponse } from 'next/server';
import { dbFetch } from '@/lib/server-db';
import { requireVerifiedOwner } from '@/lib/owner-auth';

export async function POST(request: Request) {
  try {
    const auth = await requireVerifiedOwner(request);
    if (auth.response) return auth.response;
    const body = await request.json().catch(() => ({}));
    const requestedEmail = String(body?.email || '').trim().toLowerCase();
    if (requestedEmail && requestedEmail !== auth.user.email) {
      return NextResponse.json({ ok: false, error: 'business_email_must_match_verified_owner' }, { status: 403 });
    }
    const result = await dbFetch('rpc/create_business_engine_onboarding', {
      method: 'POST',
      body: JSON.stringify({
        p_business_name: String(body?.businessName || '').trim(),
        p_business_email: auth.user.email,
        p_plan: String(body?.plan || 'START').toUpperCase(),
        p_domain: body?.domain ? String(body.domain).trim().toLowerCase() : null,
        p_owner_user_id: auth.user.id,
        p_monthly_ad_budget_cents: body?.monthlyAdBudgetCents == null ? null : Number(body.monthlyAdBudgetCents),
      }),
    });

    const row = Array.isArray(result) ? result[0] : result;
    if (!row?.order_id || !row?.workspace_id) {
      return NextResponse.json({ ok: false, error: 'Commercial order creation was incomplete.' }, { status: 500 });
    }
    return NextResponse.json({
      ok: true,
      orderId: row.order_id,
      workspaceId: row.workspace_id,
      campaignId: row.campaign_id,
      plan: row.plan,
      setupAmountZar: row.setup_amount_zar,
      monthlyAmountZar: row.monthly_amount_zar,
      status: row.status,
      nextAction: row.next_action,
    });
  } catch (error) {
    console.error('Business Engine commercial onboarding failed', error);
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : 'Unable to create onboarding.' }, { status: 400 });
  }
}
