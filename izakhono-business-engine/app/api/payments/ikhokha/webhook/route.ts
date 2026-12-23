import { NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { dbFetch } from '../../../../../lib/server-db';

function verifySignature(rawBody: string, timestamp: string, signature: string, secret: string) {
  if (!timestamp || !signature || !secret) return false;
  const seconds = Number(timestamp);
  const age = Math.abs(Math.floor(Date.now() / 1000) - seconds);
  if (!Number.isFinite(age) || age > 300) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const secret = process.env.IZAKHONO_PAY_WEBHOOK_SECRET || '';
  const rawBody = await request.text();
  const timestamp = request.headers.get('x-izakhono-timestamp') || '';
  const signature = request.headers.get('x-izakhono-signature') || '';

  if (!verifySignature(rawBody, timestamp, signature, secret)) {
    return NextResponse.json({ ok: false, error: 'Invalid IZAKHONO PAY webhook signature.' }, { status: 401 });
  }

  try {
    const event = JSON.parse(rawBody);
    const expectedMerchant = (process.env.IZAKHONO_PAY_APP_SLUG || 'kora').toLowerCase();
    if (String(event?.merchant || '').toLowerCase() !== expectedMerchant) {
      return NextResponse.json({ ok: false, error: 'Merchant scope mismatch.' }, { status: 403 });
    }
    if (event?.event !== 'payment.paid' || event?.intent?.provider !== 'ikhokha') {
      return NextResponse.json({ ok: true, ignored: true, reason: 'event_not_eligible' });
    }

    const intent = event.intent;
    const metadata = intent.metadata || {};
    const commercialOrderId = String(metadata.commercial_order_id || '');
    if (!commercialOrderId || !event.event_id) {
      return NextResponse.json({ ok: false, error: 'Commercial order or event reference missing.' }, { status: 400 });
    }

    const orders = await dbFetch(
      `business_engine_commercial_orders?select=id,setup_amount_zar,monthly_amount_zar,status&id=eq.${encodeURIComponent(commercialOrderId)}`,
    );
    const order = orders?.[0];
    if (!order) return NextResponse.json({ ok: false, error: 'Commercial order not found.' }, { status: 404 });

    const expectedMinor = Math.round((Number(order.setup_amount_zar || 0) + Number(order.monthly_amount_zar || 0)) * 100);
    if (String(intent.currency || '').toUpperCase() !== 'ZAR' || Number(intent.amount_minor) !== expectedMinor) {
      return NextResponse.json({ ok: false, error: 'Verified payment does not match the expected initial invoice.' }, { status: 409 });
    }

    const recorded = await dbFetch('rpc/record_business_engine_payment_event', {
      method: 'POST',
      body: JSON.stringify({
        p_provider: 'ikhokha',
        p_event_id: String(event.event_id),
        p_event_type: 'payment.paid',
        p_commercial_order_id: commercialOrderId,
        p_provider_reference: intent.provider_reference || intent.reference || null,
        p_payload: event,
      }),
    });

    const row = Array.isArray(recorded) ? recorded[0] : recorded;
    const eventId = row?.id || row?.event_id || row;
    if (eventId) {
      await dbFetch('rpc/activate_business_engine_payment_event', {
        method: 'POST',
        body: JSON.stringify({ p_event_id: eventId }),
      });
    }

    return NextResponse.json({ ok: true, received: true, provider: 'ikhokha' });
  } catch (error) {
    console.error('Business Engine iKhokha webhook failed', error);
    return NextResponse.json({ ok: false, error: 'Webhook processing failed.' }, { status: 500 });
  }
}
