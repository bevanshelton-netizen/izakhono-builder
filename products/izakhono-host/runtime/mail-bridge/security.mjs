import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const EMAIL = /^[^\s<>@,;:]+@[^\s<>@,;:]+\.[^\s<>@,;:]+$/;

export function safeEqualSecret(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function loadTenantConfig(raw) {
  if (!raw) throw new Error('IZAKHONO_MAIL_TENANTS_JSON is required');
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error('tenant_config_invalid_json'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length === 0) {
    throw new Error('tenant_config_must_be_nonempty_object');
  }
  const tenants = new Map();
  const seenTokens = new Set();
  for (const [id, value] of Object.entries(parsed)) {
    if (!/^[a-z0-9][a-z0-9_-]{1,62}$/i.test(id)) throw new Error('tenant_id_invalid');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('tenant_entry_invalid');
    if (typeof value.token !== 'string' || value.token.length < 32) throw new Error('tenant_token_must_be_at_least_32_characters');
    if (seenTokens.has(value.token)) throw new Error('tenant_tokens_must_be_unique');
    seenTokens.add(value.token);
    if (!Array.isArray(value.allowedFrom) || value.allowedFrom.length === 0) throw new Error('tenant_allowedFrom_required');
    const allowedFrom = new Set();
    for (const address of value.allowedFrom) {
      if (typeof address !== 'string' || !EMAIL.test(address) || /[\r\n]/.test(address)) throw new Error('tenant_sender_address_invalid');
      allowedFrom.add(address.trim().toLowerCase());
    }
    tenants.set(id, { token: value.token, allowedFrom });
  }
  return tenants;
}

export function authenticateTenant(authorization, tenants) {
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) return null;
  const supplied = authorization.slice(7);
  for (const [id, tenant] of tenants) {
    if (safeEqualSecret(tenant.token, supplied)) return { id, ...tenant };
  }
  return null;
}

export function validateSendPayload(body, allowedFrom) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'invalid_payload' };
  const to = typeof body.to === 'string' ? body.to.trim() : body.to?.email;
  const from = typeof body.from === 'string' ? body.from.trim() : body.from?.email;
  const replyTo = typeof body.reply_to === 'string' ? body.reply_to.trim() : body.reply_to?.email;
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const text = typeof body.body_text === 'string' ? body.body_text : '';
  const html = typeof body.body_html === 'string' ? body.body_html : '';
  const key = typeof body.idempotency_key === 'string' ? body.idempotency_key.trim() : '';

  if (!to || !from || !subject || (!text.trim() && !html.trim()) || !key) return { error: 'missing_required_fields' };
  if (!EMAIL.test(to) || !EMAIL.test(from) || (replyTo && !EMAIL.test(replyTo))) return { error: 'invalid_email_address' };
  if (!allowedFrom.has(from.toLowerCase())) return { error: 'sender_not_authorized' };
  if (/[\r\n\u0000-\u001f\u007f]/.test(subject) || subject.length > 998) return { error: 'invalid_subject' };
  if (key.length < 8 || key.length > 128 || /[^a-zA-Z0-9._:-]/.test(key)) return { error: 'invalid_idempotency_key' };
  if (text.length > 100000 || html.length > 100000) return { error: 'message_body_too_large' };
  return { value: { to, from, replyTo: replyTo || undefined, subject, text, html, key } };
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export async function reserveIdempotency(directory, tenantId, key, fingerprint) {
  const tenantDir = path.join(directory, digest(tenantId));
  await fs.mkdir(tenantDir, { recursive: true, mode: 0o700 });
  const file = path.join(tenantDir, digest(key) + '.json');
  const record = { fingerprint, status: 'pending', createdAt: new Date().toISOString() };
  try {
    const handle = await fs.open(file, 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify(record)); await handle.sync(); } finally { await handle.close(); }
    return { state: 'reserved', file };
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    let existing;
    try { existing = JSON.parse(await fs.readFile(file, 'utf8')); } catch { return { state: 'conflict' }; }
    if (existing.fingerprint !== fingerprint) return { state: 'key_reused' };
    if (existing.status === 'sent') return { state: 'sent', messageId: existing.messageId };
    return { state: 'in_progress_or_failed' };
  }
}

export async function finishIdempotency(file, status, messageId = null, fingerprint) {
  const record = { fingerprint, status, messageId, updatedAt: new Date().toISOString() };
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  await fs.writeFile(temp, JSON.stringify(record), { mode: 0o600, flag: 'wx' });
  await fs.rename(temp, file);
}

export function requestFingerprint(message) {
  return digest(JSON.stringify({
    to: message.to, from: message.from, replyTo: message.replyTo,
    subject: message.subject, text: message.text, html: message.html,
  }));
}
