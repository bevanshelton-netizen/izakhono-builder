import { dbFetch } from '@/lib/server-db';

type Plan = 'START' | 'GROW' | 'PRO' | 'ENTERPRISE';

function appUrl(request: Request) {
  const configured = process.env.BUSINESS_ENGINE_APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  return (configured || new URL(request.url).origin).replace(/\/$/, '');
}

function payConfig() {
  const baseUrl = (process.env.IZAKHONO_PAY_URL || '').replace(/\/$/, '');
  const apiKey = process.env.IZAKHONO_PAY_API_KEY || '';
  const appSlug = (process.env.IZAKHONO_PAY_APP_SLUG || 'kora').toLowerCase();
  if (!baseUrl || !apiKey || !appSlug) {
    throw new Error('IZAKHONO PAY is not configured: IZAKHONO_PAY_URL, IZAKHONO_PAY_API_KEY and IZAKHONO_PAY_APP_SLUG are required.');
  }
  return { baseUrl, apiKey, appSlug };
}

export async function createBusinessEngineCheckout(request: Request, order: any) {
  const plan = String(order.plan || '').toUpperCase() as Plan;
  if (!['START', 'GROW', 'PRO', 'ENTERPRISE'].includes(plan)) {
    throw new Error(`Unsupported Business Engine plan: ${plan}.`);
  }

  const setup = Number(order.setup_amount_zar || 0);
  const firstMonth = Number(order.monthly_amount_zar || 0);
  const initialInvoice = setup + firstMonth;
  const amountMinor = Math.round(initialInvoice * 100);
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 100) {
    throw new Error('The initial invoice must total at least R1.00.');
  }

  const { baseUrl, apiKey, appSlug } = payConfig();
  const base = appUrl(request);
  const existing = await dbFetch(
    `business_engine_payment_checkout?select=id,checkout_reference,checkout_url,status&commercial_order_id=eq.${encodeURIComponent(order.id)}&provider=eq.ikhokha&limit=1`,
  );
  const current = existing?.[0];
  if (current?.status === 'created' && current.checkout_url) {
    return { checkoutUrl: current.checkout_url, checkoutReference: current.checkout_reference };
  }

  const idempotencyKey = `business-engine-${String(order.id)}`;
  const response = await fetch(`${baseUrl}/api/v1/intents`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-izakhono-key': apiKey,
      'x-izakhono-app': appSlug,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({
      amount_minor: amountMinor,
      currency: 'ZAR',
      email: String(order.business_email || ''),
      description: `Business Engine ${plan}: setup and first month`,
      provider: 'ikhokha',
      metadata: {
        commercial_order_id: String(order.id),
        plan,
        setup_amount_zar: setup,
        first_month_amount_zar: firstMonth,
        billing_stage: 'initial_invoice',
      },
      return_url: `${base}/?payment=success&commercialOrderId=${encodeURIComponent(order.id)}`,
      cancel_url: `${base}/?payment=cancelled&commercialOrderId=${encodeURIComponent(order.id)}`,
    }),
    cache: 'no-store',
    redirect: 'error',
  });

  const payload = await response.json().catch(() => null);
  const intent = payload?.intent;
  if (!response.ok || !payload?.ok || !intent?.id || !intent?.reference || !intent?.checkout_url) {
    const message = payload?.error?.message || payload?.error || `IZAKHONO PAY rejected checkout (${response.status}).`;
    throw new Error(typeof message === 'string' ? message : JSON.stringify(message));
  }

  await dbFetch('business_engine_payment_checkout', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      commercial_order_id: order.id,
      provider: 'ikhokha',
      checkout_reference: intent.reference,
      checkout_url: intent.checkout_url,
      setup_amount_zar: setup,
      currency: 'ZAR',
      status: 'created',
      metadata: {
        plan,
        izakhono_pay_intent_id: intent.id,
        first_month_amount_zar: firstMonth,
        initial_invoice_amount_zar: initialInvoice,
        billing_stage: 'initial_invoice',
      },
    }),
  });

  return {
    checkoutUrl: intent.checkout_url,
    checkoutReference: intent.reference,
    paymentIntentId: intent.id,
  };
}
