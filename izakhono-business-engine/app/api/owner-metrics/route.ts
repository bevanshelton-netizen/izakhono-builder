import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { dbFetch } from '@/lib/server-db';

export const dynamic = 'force-dynamic';

function authorized(request: Request) {
  const expected = process.env.BUSINESS_ENGINE_METRICS_SECRET || '';
  const supplied = request.headers.get('x-business-engine-owner-key') || '';
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, error: 'Owner authorization required.' }, { status: 401 });
  }
  try {
    const result = await dbFetch('rpc/get_business_engine_owner_metrics', { method: 'POST', body: '{}' });
    const metrics = Array.isArray(result) ? result[0] : result;
    return NextResponse.json({ ok: true, metrics }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error) {
    console.error('Business Engine owner metrics failed', error);
    return NextResponse.json({ ok: false, error: 'Owner metrics unavailable. Confirm the customer-counter migration is applied.' }, { status: 503 });
  }
}
