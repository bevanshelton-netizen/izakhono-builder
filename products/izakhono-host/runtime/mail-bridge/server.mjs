import http from 'node:http';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import {
  authenticateTenant, finishIdempotency, loadTenantConfig,
  requestFingerprint, reserveIdempotency, validateSendPayload,
} from './security.mjs';

const port = Number(process.env.PORT || 8091);
const smtpHost = process.env.SMTP_HOST || 'stalwart';
const smtpPort = Number(process.env.SMTP_PORT || 587);
const smtpUser = process.env.SMTP_USER || '';
const smtpPass = process.env.SMTP_PASS || '';
const smtpSecure = String(process.env.SMTP_TLS_MODE || 'starttls').toLowerCase() === 'tls';
const idempotencyDir = process.env.IZAKHONO_MAIL_IDEMPOTENCY_DIR || '/var/lib/izakhono-mail-bridge/idempotency';
const maxBodyBytes = 128 * 1024;
const tenants = loadTenantConfig(process.env.IZAKHONO_MAIL_TENANTS_JSON || '');

if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT_invalid');
if (!smtpUser || !smtpPass) throw new Error('SMTP_USER_and_SMTP_PASS_required');

const transporter = nodemailer.createTransport({
  host: smtpHost, port: smtpPort, secure: smtpSecure,
  requireTLS: !smtpSecure,
  auth: { user: smtpUser, pass: smtpPass },
  connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
});

function send(res, status, body) {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > maxBodyBytes) return reject(Object.assign(new Error('too_large'), { code: 'too_large' }));
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBodyBytes) { tooLarge = true; return; }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(Object.assign(new Error('too_large'), { code: 'too_large' }));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('invalid_json'), { code: 'invalid_json' })); }
    });
    req.on('error', reject);
    req.on('aborted', () => reject(new Error('request_aborted')));
  });
}

async function main(req, res) {
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, { ok: true, service: 'IZAKHONO MAIL bridge', configured: Boolean(smtpUser && smtpPass && tenants.size) });
  }
  if (req.method !== 'POST' || req.url !== '/v1/send') return send(res, 404, { error: 'not_found' });
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'application_json_required' });

  const tenant = authenticateTenant(req.headers.authorization, tenants);
  if (!tenant) return send(res, 401, { error: 'unauthorized' });

  let body;
  try { body = await readJson(req); }
  catch (error) {
    return send(res, error?.code === 'too_large' ? 413 : 400, { error: error?.code === 'too_large' ? 'request_too_large' : 'invalid_json' });
  }
  const checked = validateSendPayload(body, tenant.allowedFrom);
  if (checked.error) return send(res, 400, { error: checked.error });
  const message = checked.value;

  const fingerprint = requestFingerprint(message);
  let reservation;
  try { reservation = await reserveIdempotency(idempotencyDir, tenant.id, message.key, fingerprint); }
  catch { return send(res, 503, { error: 'idempotency_store_unavailable' }); }
  if (reservation.state === 'key_reused') return send(res, 409, { error: 'idempotency_key_reused_with_different_payload' });
  if (reservation.state === 'sent') return send(res, 200, { ok: true, duplicate: true, smtp_accepted: true, message_id: reservation.messageId });
  if (reservation.state !== 'reserved') return send(res, 409, { error: 'idempotency_key_already_used_or_in_progress' });

  try {
    const info = await transporter.sendMail({
      envelope: { from: message.from, to: message.to },
      from: message.from, to: message.to,
      replyTo: message.replyTo,
      subject: message.subject,
      text: message.text || undefined,
      html: message.html || undefined,
      headers: { 'X-IZAKHONO-Tenant': tenant.id, 'X-IZAKHONO-Request-ID': crypto.randomUUID() },
    });
    await finishIdempotency(reservation.file, 'sent', info.messageId, fingerprint);
    return send(res, 202, { ok: true, smtp_accepted: true, delivery_claim: false, message_id: info.messageId, accepted: info.accepted });
  } catch (error) {
    try { await finishIdempotency(reservation.file, 'failed', null, fingerprint); } catch {}
    console.error('[MAIL] SMTP submission failed:', error?.message || 'unknown_error');
    return send(res, 502, { error: 'smtp_submission_failed', smtp_accepted: false });
  }
}

http.createServer((req, res) => {
  main(req, res).catch(() => send(res, 500, { error: 'internal_error' }));
}).listen(port, '0.0.0.0', () => {
  console.log('IZAKHONO MAIL bridge listening');
});
