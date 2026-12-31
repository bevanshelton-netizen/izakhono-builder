import { NextResponse } from 'next/server';
import { dbFetch } from '@/lib/server-db';
import { createBusinessEngineCheckout } from '@/lib/payment';
import { requireVerifiedOwner } from '@/lib/owner-auth';

/**
 * Creates an iKhokha checkout through the central IZAKHONO PAY service.
 * Browser redirects never activate an order; verified gateway webhooks remain the
 * sole authority for paid-order activation.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireVerifiedOwner(request);
    if (auth.response) return auth.response;
    const body = await request.json().catch(() => ({}));
    const orderId = String(body?.commercialOrderId || '').trim();
    if (!orderId) return NextResponse.json({ ok: false, error: 'commercialOrderId is required.' }, { status: 400 });

    const orders = await dbFetch(`business_engine_commercial_orders?select=id,customer_user_id,plan,business_name,business_email,setup_amount_zar,monthly_amount_zar,status,payment_provider&id=eq.${encodeURIComponent(orderId)}`);
    const order = orders?.[0];
    if (!order || String(order.customer_user_id || '') !== auth.user.id) return NextResponse.json({ ok: false, error: 'Commercial order not found.' }, { status: 404 });
    if (!['payment_pending', 'paid', 'provisioning', 'active'].includes(String(order.status))) {
      return NextResponse.json({ ok: false, error: `Order cannot enter checkout from status ${order.status}.` }, { status: 409 });
    }
    if (['paid', 'provisioning', 'active'].includes(String(order.status))) {
      return NextResponse.json({
        ok: true,
        order: { id: order.id, status: order.status },
        payment: { activationAuthority: 'verified_webhook', checkoutAlreadyCompleted: true },
        nextAction: 'already_paid',
        checkoutUrl: null,
      });
    }

    const provider = (process.env.BUSINESS_ENGINE_PAYMENT_PROVIDER || 'ikhokha').toLowerCase();
    if (provider !== 'ikhokha') {
      return NextResponse.json({ ok: false, error: 'iKhokha is the only approved payment provider.' }, { status: 503 });
    }

    const checkout = await createBusinessEngineCheckout(request, order);
    return NextResponse.json({
      ok: true,
      order: {
        id: order.id,
        plan: order.plan,
        businessName: order.business_name,
        businessEmail: order.business_email,
        setupAmountZar: order.setup_amount_zar,
        monthlyAmountZar: order.monthly_amount_zar,
        status: order.status,
      },
      payment: {
        provider: 'ikhokha',
        configured: true,
        checkoutUrl: checkout.checkoutUrl,
        checkoutReference: checkout.checkoutReference,
        liveChargeCreated: false,
        activationAuthority: 'verified_webhook',
      },
      checkoutUrl: checkout.checkoutUrl || null,
      checkoutReference: checkout.checkoutReference || null,
      nextAction: checkout.checkoutUrl ? 'redirect_to_checkout' : 'provider_checkout_adapter',
    });
  } catch (error) {
    console.error('Business Engine checkout failed', error);
    const message = error instanceof Error ? error.message : 'Unable to create secure checkout.';
    const status = /not configured|missing/i.test(message) ? 503 : 500;
    return NextResponse.json({ ok: false, error: message, activationAuthority: 'verified_webhook' }, { status });
  }
}
