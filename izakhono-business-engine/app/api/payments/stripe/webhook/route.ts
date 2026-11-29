import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json({
    ok: false,
    error: 'provider_disabled',
    message: 'Stripe has been retired. The only accepted payment event source is the signed IZAKHONO PAY iKhokha merchant webhook.',
    allowed_provider: 'ikhokha',
  }, { status: 410 });
}
