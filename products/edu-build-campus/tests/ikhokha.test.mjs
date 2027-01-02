import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IzakhonoIkhokhaGateway,
  ikhokhaSigningPayload,
} from '../src/ikhokha.mjs';

const SECRET = 'test-secret-not-real';
const APP_ID = 'test-app-id';
const CALLBACK = 'https://campus.example.invalid/api/edu-build/v1/webhooks/ikhokha?tenant=private';

async function signature(secret, path, body) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const bytes = await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(ikhokhaSigningPayload(path, body)),
  );
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fixture(fetcher = async () => new Response(JSON.stringify({
  responseCode: '00',
  paylinkID: 'paylink-123',
  paylinkUrl: 'https://securepay.ikhokha.red/paylink-123',
  externalTransactionID: 'EDUBUILD-INV-2027-0001',
}), { status: 200 })) {
  return new IzakhonoIkhokhaGateway({
    applicationId: APP_ID,
    applicationSecret: SECRET,
    entityId: 'merchant-entity',
    requesterUrl: 'https://campus.example.invalid/finance',
    callbackUrl: CALLBACK,
    successPageUrl: 'https://campus.example.invalid/payment/success',
    failurePageUrl: 'https://campus.example.invalid/payment/failure',
    cancelUrl: 'https://campus.example.invalid/payment/cancel',
    mode: 'test',
    fetcher,
  });
}

test('creates a signed iKhokha payment link using integer ZAR cents', async () => {
  let request;
  const gateway = fixture(async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      responseCode: '00',
      paylinkID: 'paylink-123',
      paylinkUrl: 'https://securepay.ikhokha.red/paylink-123',
      externalTransactionID: 'EDUBUILD-INV-2027-0001',
    }), { status: 200 });
  });
  const result = await gateway.createPaymentLink({
    amountCents: 250000,
    externalTransactionId: 'EDUBUILD-INV-2027-0001',
    paymentReference: 'INV-2027-0001',
    description: 'EDU-BUILD tuition',
  });
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.amount, 250000);
  assert.equal(payload.currency, 'ZAR');
  assert.equal(payload.mode, 'test');
  assert.equal(payload.entityID, 'merchant-entity');
  assert.equal(request.options.headers['IK-APPID'], APP_ID);
  assert.equal(request.options.headers['IK-SIGN'], await signature(
    SECRET, '/public-api/v1/api/payment', request.options.body,
  ));
  assert.equal(result.provider, 'ikhokha');
  assert.equal(result.paylinkId, 'paylink-123');
  assert.equal(result.status, 'pending');
});

test('rejects invalid amounts, unsafe transaction IDs and untrusted payment URLs', async () => {
  const gateway = fixture();
  await assert.rejects(gateway.createPaymentLink({
    amountCents: 1.5, externalTransactionId: 'EDUBUILD-INV-2027-0001',
  }), /positive integer/);
  await assert.rejects(gateway.createPaymentLink({
    amountCents: 100, externalTransactionId: 'short',
  }), /unique external transaction ID/);

  const untrusted = fixture(async () => new Response(JSON.stringify({
    responseCode: '00', paylinkID: 'x',
    paylinkUrl: 'https://attacker.invalid/collect',
    externalTransactionID: 'EDUBUILD-INV-2027-0001',
  }), { status: 200 }));
  await assert.rejects(untrusted.createPaymentLink({
    amountCents: 100, externalTransactionId: 'EDUBUILD-INV-2027-0001',
  }), /valid payment link/);
});

test('verifies the iKhokha webhook signature using the configured callback path', async () => {
  const gateway = fixture();
  const body = {
    paylinkID: 'paylink-123',
    status: 'SUCCESS',
    externalTransactionID: 'EDUBUILD-INV-2027-0001',
    responseCode: '00',
    text: 'excluded by the documented callback signing sample',
  };
  const signedBody = { ...body };
  delete signedBody.text;
  const sign = await signature(SECRET, '/api/edu-build/v1/webhooks/ikhokha', JSON.stringify(signedBody));
  assert.equal(await gateway.verifyWebhookSignature({
    body,
    headers: { 'ik-appid': APP_ID, 'ik-sign': sign },
  }), true);
  assert.equal(await gateway.verifyWebhookSignature({
    body,
    headers: { 'ik-appid': 'wrong-app', 'ik-sign': sign },
  }), false);
  assert.equal(await gateway.verifyWebhookSignature({
    body,
    headers: { 'ik-appid': APP_ID, 'ik-sign': '0'.repeat(64) },
  }), false);
});

test('settlement requires signed callback and independent provider status plus exact amount', async () => {
  let statusCalls = 0;
  const gateway = fixture(async (url, options) => {
    statusCalls += 1;
    assert.equal(options.method, 'GET');
    assert.match(url, /externalReference=EDUBUILD-INV-2027-0001/);
    return new Response(JSON.stringify({
      paylinkID: 'paylink-123',
      status: 'PAID',
      amount: 250000,
    }), { status: 200 });
  });
  const body = {
    paylinkID: 'paylink-123',
    status: 'SUCCESS',
    externalTransactionID: 'EDUBUILD-INV-2027-0001',
    responseCode: '00',
  };
  const sign = await signature(SECRET, '/api/edu-build/v1/webhooks/ikhokha', JSON.stringify(body));
  const result = await gateway.verifySuccessfulPayment({
    body,
    headers: { 'ik-appid': APP_ID, 'ik-sign': sign },
    expected: {
      paylinkId: 'paylink-123',
      externalTransactionId: 'EDUBUILD-INV-2027-0001',
      amountCents: 250000,
    },
  });
  assert.equal(result.verified, true);
  assert.equal(result.reason, 'provider_confirmed');
  assert.equal(statusCalls, 1);
});

test('does not query or settle when the callback is invalid or provider amount differs', async () => {
  let statusCalls = 0;
  const gateway = fixture(async () => {
    statusCalls += 1;
    return new Response(JSON.stringify({
      paylinkID: 'paylink-123', status: 'PAID', amount: 249999,
    }), { status: 200 });
  });
  const body = {
    paylinkID: 'paylink-123',
    status: 'SUCCESS',
    externalTransactionID: 'EDUBUILD-INV-2027-0001',
    responseCode: '00',
  };
  const invalid = await gateway.verifySuccessfulPayment({
    body, headers: { 'ik-appid': APP_ID, 'ik-sign': 'invalid' },
    expected: { paylinkId: 'paylink-123', externalTransactionId: body.externalTransactionID, amountCents: 250000 },
  });
  assert.equal(invalid.verified, false);
  assert.equal(statusCalls, 0);

  const sign = await signature(SECRET, '/api/edu-build/v1/webhooks/ikhokha', JSON.stringify(body));
  const mismatch = await gateway.verifySuccessfulPayment({
    body, headers: { 'ik-appid': APP_ID, 'ik-sign': sign },
    expected: { paylinkId: 'paylink-123', externalTransactionId: body.externalTransactionID, amountCents: 250000 },
  });
  assert.equal(mismatch.verified, false);
  assert.equal(mismatch.reason, 'provider_status_mismatch');
  assert.equal(statusCalls, 1);
});

test('gateway configuration refuses insecure callback and checkout URLs', () => {
  assert.throws(() => new IzakhonoIkhokhaGateway({
    applicationId: APP_ID, applicationSecret: SECRET, entityId: 'entity',
    requesterUrl: 'http://campus.invalid',
    callbackUrl: CALLBACK,
    successPageUrl: 'https://campus.invalid/success',
    failurePageUrl: 'https://campus.invalid/failure',
    cancelUrl: 'https://campus.invalid/cancel',
  }), /must use HTTPS/);
});
