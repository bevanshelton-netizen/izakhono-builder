import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { recordPaidWorkspaceUsage } from '@/lib/usage-metrics';

const allowed = new Set([
  'growth_plan_generated','lead_captured','crm_record_created','booking_requested',
  'booking_confirmed','reception_conversation_handled','website_published','campaign_published',
]);

function authorized(request: Request) {
  const expected = process.env.BUSINESS_ENGINE_USAGE_INGEST_SECRET || '';
  const supplied = request.headers.get('x-business-engine-usage-key') || '';
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected), b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorized(request)) return NextResponse.json({ ok:false, error:'Internal service authorization required.' }, { status:401 });
  try {
    const body = await request.json();
    const workspaceId = String(body?.workspaceId || '').trim();
    const eventType = String(body?.eventType || '').trim();
    const eventKey = String(body?.eventKey || '').trim();
    const source = String(body?.source || 'internal_service').trim().slice(0,80);
    const metadata = body?.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata) ? body.metadata : {};
    if (!workspaceId || !eventKey || !allowed.has(eventType)) {
      return NextResponse.json({ ok:false, error:'workspaceId, supported eventType and stable eventKey are required.' }, { status:400 });
    }
    const result = await recordPaidWorkspaceUsage({ workspaceId, eventType: eventType as any, eventKey, source, metadata });
    return NextResponse.json({ ok:true, recorded:Boolean(result) });
  } catch (error) {
    console.error('Business Engine internal usage ingest failed', error);
    return NextResponse.json({ ok:false, error:'Usage event rejected. Confirm paid workspace and migration.' }, { status:409 });
  }
}
