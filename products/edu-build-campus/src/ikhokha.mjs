const DEFAULT_ENDPOINT = 'https://api.ikhokha.com/public-api/v1/api/payment';
const STATUS_ENDPOINT = 'https://api.ikhokha.com/public-api/v1/api/getStatus/external';

function escapeSigningPayload(value) {
  return value.replace(/[\\\"']/g, (character) => '\\' + character)
    .replace(/\u0000/g, '\\0');
}

export function ikhokhaSigningPayload(path, body = '') {
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new TypeError('A URL path is required for iKhokha signing.');
  }
  return escapeSigningPayload(path + body);
}

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(value),
  ));
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

function requireHttpsUrl(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new TypeError(name + ' must be a valid HTTPS URL.'); }
  if (url.protocol !== 'https:') throw new TypeError(name + ' must use HTTPS.');
  return url;
}

function readHeader(headers, name) {
  if (headers && typeof headers.get === 'function') return headers.get(name);
  const key = Object.keys(headers || {}).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : null;
}

function safePaymentUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:'
    && (url.hostname === 'ikhokha.red' || url.hostname.endsWith('.ikhokha.red')
      || url.hostname === 'ikhokha.com' || url.hostname.endsWith('.ikhokha.com'));
}

export class IzakhonoIkhokhaGateway {
  constructor({
    applicationId,
    applicationSecret,
    entityId,
    requesterUrl,
    callbackUrl,
    successPageUrl,
    failurePageUrl,
    cancelUrl,
    mode = 'test',
    endpoint = DEFAULT_ENDPOINT,
    statusEndpoint = STATUS_ENDPOINT,
    fetcher = fetch,
  }) {
    if (![applicationId, applicationSecret, entityId].every((value) => typeof value === 'string' && value.trim())) {
      throw new TypeError('iKhokha application credentials and merchant entity ID are required.');
    }
    this.applicationId = applicationId.trim();
    this.applicationSecret = applicationSecret.trim();
    this.entityId = entityId.trim();
    this.requesterUrl = requireHttpsUrl(requesterUrl, 'requesterUrl').toString();
    this.callbackUrl = requireHttpsUrl(callbackUrl, 'callbackUrl');
    this.successPageUrl = requireHttpsUrl(successPageUrl, 'successPageUrl').toString();
    this.failurePageUrl = requireHttpsUrl(failurePageUrl, 'failurePageUrl').toString();
    this.cancelUrl = requireHttpsUrl(cancelUrl, 'cancelUrl').toString();
    if (!['test', 'live'].includes(mode)) throw new TypeError('iKhokha mode must be test or live.');
    this.mode = mode;
    this.endpoint = requireHttpsUrl(endpoint, 'iKhokha endpoint');
    this.statusEndpoint = requireHttpsUrl(statusEndpoint, 'iKhokha status endpoint');
    this.fetcher = fetcher;
  }

  async signedHeaders(path, body = '') {
    const signature = await hmacHex(
      this.applicationSecret,
      ikhokhaSigningPayload(path, body),
    );
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'IK-APPID': this.applicationId,
      'IK-SIGN': signature,
    };
  }

  async createPaymentLink({
    amountCents,
    externalTransactionId,
    paymentReference,
    description,
    externalEntityId,
  }) {
    if (!Number.isSafeInteger(amountCents) || amountCents < 1) {
      throw new TypeError('Payment amount must be a positive integer number of ZAR cents.');
    }
    if (typeof externalTransactionId !== 'string'
      || !/^[A-Za-z0-9._:-]{8,128}$/.test(externalTransactionId)) {
      throw new TypeError('A unique external transaction ID of 8–128 safe characters is required.');
    }
    const payload = {
      entityID: this.entityId,
      ...(externalEntityId ? { externalEntityID: String(externalEntityId) } : {}),
      amount: amountCents,
      currency: 'ZAR',
      requesterUrl: this.requesterUrl,
      ...(description ? { description: String(description).slice(0, 120) } : {}),
      ...(paymentReference ? { paymentReference: String(paymentReference).slice(0, 64) } : {}),
      mode: this.mode,
      externalTransactionID: externalTransactionId,
      urls: {
        callbackUrl: this.callbackUrl.toString(),
        successPageUrl: this.successPageUrl,
        failurePageUrl: this.failurePageUrl,
        cancelUrl: this.cancelUrl,
      },
    };
    const body = JSON.stringify(payload);
    const headers = await this.signedHeaders(this.endpoint.pathname, body);
    const response = await this.fetcher(this.endpoint.toString(), {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result || result.responseCode !== '00'
      || !result.paylinkID || !safePaymentUrl(result.paylinkUrl)
      || result.externalTransactionID !== externalTransactionId) {
      throw new Error('iKhokha did not return a valid payment link. No payment has been recorded as settled.');
    }
    return Object.freeze({
      provider: 'ikhokha',
      paylinkId: String(result.paylinkID),
      paymentUrl: String(result.paylinkUrl),
      externalTransactionId,
      amountCents,
      currency: 'ZAR',
      status: 'pending',
    });
  }

  async verifyWebhookSignature({ body, headers }) {
    const appId = readHeader(headers, 'ik-appid');
    const received = readHeader(headers, 'ik-sign');
    if (!constantTimeEqual(String(appId || ''), this.applicationId) || typeof received !== 'string') {
      return false;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const signedBody = { ...body };
    delete signedBody.text;
    const payload = JSON.stringify(signedBody);
    const expected = await hmacHex(
      this.applicationSecret,
      ikhokhaSigningPayload(this.callbackUrl.pathname, payload),
    );
    return constantTimeEqual(expected, received.trim().toLowerCase());
  }

  async fetchPaymentStatus({ externalTransactionId }) {
    if (typeof externalTransactionId !== 'string' || !externalTransactionId.trim()) {
      throw new TypeError('External transaction ID is required for status verification.');
    }
    const url = new URL(this.statusEndpoint);
    url.searchParams.set('externalReference', externalTransactionId);
    const path = url.pathname + url.search;
    const headers = await this.signedHeaders(path, '');
    const response = await this.fetcher(url.toString(), {
      method: 'GET',
      headers,
      redirect: 'error',
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result || typeof result !== 'object') {
      throw new Error('iKhokha payment status could not be independently verified.');
    }
    return result;
  }

  /**
   * A signed callback is necessary but not sufficient. Independently query
   * iKhokha and compare its transaction, link and amount with our own record.
   */
  async verifySuccessfulPayment({ body, headers, expected }) {
    if (!(await this.verifyWebhookSignature({ body, headers }))) {
      return { verified: false, reason: 'invalid_signature' };
    }
    if (!expected
      || body.status !== 'SUCCESS'
      || body.responseCode !== '00'
      || body.externalTransactionID !== expected.externalTransactionId
      || body.paylinkID !== expected.paylinkId) {
      return { verified: false, reason: 'callback_mismatch' };
    }
    const status = await this.fetchPaymentStatus({
      externalTransactionId: expected.externalTransactionId,
    });
    const providerAmount = Number(status.amount);
    const verified = status.paylinkID === expected.paylinkId
      && status.status === 'PAID'
      && Number.isSafeInteger(providerAmount)
      && providerAmount === expected.amountCents;
    return {
      verified,
      reason: verified ? 'provider_confirmed' : 'provider_status_mismatch',
      providerStatus: String(status.status || 'UNKNOWN'),
    };
  }
}

export { constantTimeEqual, escapeSigningPayload };
