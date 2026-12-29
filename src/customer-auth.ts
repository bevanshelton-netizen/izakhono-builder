export interface CustomerAuthStatement {
  bind(...values: unknown[]): CustomerAuthStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

export interface CustomerAuthDB {
  prepare(sql: string): CustomerAuthStatement;
}

export interface CustomerIdentity {
  id: string;
  email: string;
  display_name: string;
  organization: string;
  status: string;
}

const ITERATIONS = 310_000;
const KEY_BYTES = 32;
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;
const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

function fromHex(value: string): Uint8Array {
  if (!/^(?:[a-f0-9]{2})+$/i.test(value)) throw new Error('Invalid encoded value');
  return Uint8Array.from(value.match(/.{2}/g) || [], part => Number.parseInt(part, 16));
}

function randomHex(bytes = 16): string {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  return toHex(value);
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  // WebCrypto's BufferSource typing requires an ArrayBuffer-backed view.
  // Copy caller-provided bytes so SharedArrayBuffer-backed views cannot leak
  // into the crypto API contract under newer TypeScript DOM definitions.
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBuffer, iterations },
    material,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

export function validateCustomerPassword(password: string): void {
  if (password.length < 12 || password.length > 128) {
    throw new Error('Password must be between 12 and 128 characters');
  }
}

export async function hashCustomerPassword(password: string): Promise<string> {
  validateCustomerPassword(password);
  const salt = fromHex(randomHex(16));
  const key = await derive(password, salt, ITERATIONS);
  return `pbkdf2-sha256$${ITERATIONS}$${toHex(salt)}$${toHex(key)}`;
}

export async function verifyCustomerPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 1_000_000) return false;
  try {
    const expected = fromHex(parts[3]);
    if (expected.length !== KEY_BYTES) return false;
    const actual = await derive(password, fromHex(parts[2]), iterations);
    return actual.reduce((diff, byte, index) => diff | (byte ^ expected[index]), 0) === 0;
  } catch {
    return false;
  }
}

async function digest(value: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

export async function createCustomerSession(
  db: CustomerAuthDB,
  customerId: string,
  now = new Date(),
): Promise<{ token: string; expiresAt: string }> {
  const token = randomHex(32);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();
  await db.prepare(
    'INSERT INTO builder_customer_sessions(id,customer_id,token_hash,expires_at,created_at,last_used_at) VALUES(?,?,?,?,?,?)',
  ).bind(`bcs_${randomHex(16)}`, customerId, await digest(token), expiresAt, now.toISOString(), now.toISOString()).run();
  return { token, expiresAt };
}

export async function resolveCustomerSession(
  db: CustomerAuthDB,
  token: string,
  now = new Date(),
): Promise<CustomerIdentity | null> {
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  const row = await db.prepare(
    `SELECT c.id,c.email,c.display_name,c.organization,c.status,s.id AS session_id
     FROM builder_customer_sessions s
     JOIN builder_customers c ON c.id=s.customer_id
     WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND c.status='active'
     LIMIT 1`,
  ).bind(await digest(token), now.toISOString()).first<CustomerIdentity & { session_id: string }>();
  if (!row) return null;
  await db.prepare('UPDATE builder_customer_sessions SET last_used_at=? WHERE id=?')
    .bind(now.toISOString(), row.session_id).run();
  return { id: row.id, email: row.email, display_name: row.display_name, organization: row.organization, status: row.status };
}

export async function revokeCustomerSession(db: CustomerAuthDB, token: string, now = new Date()): Promise<void> {
  if (!/^[a-f0-9]{64}$/i.test(token)) return;
  await db.prepare('UPDATE builder_customer_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL')
    .bind(now.toISOString(), await digest(token)).run();
}

const EMAIL_VERIFICATION_TTL_SECONDS = 60 * 30;

/** Creates a one-time email verification token; only its SHA-256 digest is persisted. */
export async function createEmailVerificationToken(
  db: CustomerAuthDB,
  customerId: string,
  now = new Date(),
): Promise<{ token: string; expiresAt: string }> {
  const token = randomHex(32);
  const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_SECONDS * 1000).toISOString();
  await db.prepare(
    'INSERT INTO builder_email_verification_tokens(id,customer_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)',
  ).bind(`bevt_${randomHex(16)}`, customerId, await digest(token), expiresAt, now.toISOString()).run();
  return { token, expiresAt };
}

/** Atomically consumes a valid token and activates only its matching pending customer. */
export async function consumeEmailVerificationToken(
  db: CustomerAuthDB,
  token: string,
  now = new Date(),
): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  const consumed = await db.prepare(
    `UPDATE builder_email_verification_tokens
     SET used_at=?
     WHERE token_hash=? AND used_at IS NULL AND expires_at>?
     RETURNING customer_id`,
  ).bind(now.toISOString(), await digest(token), now.toISOString()).first<{ customer_id: string }>();
  if (!consumed?.customer_id) return null;
  await db.prepare(
    `UPDATE builder_customers SET status='active',email_verified_at=?,updated_at=?
     WHERE id=? AND status='pending_verification'`,
  ).bind(now.toISOString(), now.toISOString(), consumed.customer_id).run();
  // A token for a customer no longer awaiting verification must not grant access.
  const check = await db.prepare(
    "SELECT id FROM builder_customers WHERE id=? AND status='active' AND email_verified_at=?",
  ).bind(consumed.customer_id, now.toISOString()).first<{ id: string }>();
  return check?.id || null;
}


export interface CustomerTenantMembership {
  tenant_id: string;
  tenant_name: string;
  role: "owner" | "admin" | "member" | "viewer";
}

/**
 * Creates a tenant for a verified, active, subscribed customer and grants the
 * creating customer the owner role. Call only from a server-side onboarding flow.
 */
export async function createCustomerTenant(
  db: CustomerAuthDB,
  customerId: string,
  tenantName: string,
  now = new Date(),
): Promise<string> {
  const name = tenantName.trim().slice(0, 120);
  if (!customerId.trim() || !name) throw new Error("Customer ID and tenant name are required.");
  const eligible = await db.prepare(
    `SELECT c.id
     FROM builder_customers c
     JOIN builder_subscriptions s ON s.customer_id=c.id
     WHERE c.id=? AND c.status='active' AND s.status='active'
       AND (s.current_period_end IS NULL OR s.current_period_end>?)
     ORDER BY s.updated_at DESC
     LIMIT 1`,
  ).bind(customerId, now.toISOString()).first<{ id: string }>();
  if (!eligible) throw new Error("An active, verified customer subscription is required to create a tenant.");

  const tenantId = `btn_${randomHex(16)}`;
  await db.prepare(
    "INSERT INTO builder_tenants(id,name,owner_customer_id,status,created_at,updated_at) VALUES(?,?,?,'active',?,?)",
  ).bind(tenantId, name, customerId, now.toISOString(), now.toISOString()).run();
  try {
    await db.prepare(
      "INSERT INTO builder_tenant_memberships(id,tenant_id,customer_id,role,status,created_at,updated_at) VALUES(?,?,?,'owner','active',?,?)",
    ).bind(`btm_${randomHex(16)}`, tenantId, customerId, now.toISOString(), now.toISOString()).run();
  } catch (error) {
    await db.prepare("DELETE FROM builder_tenants WHERE id=? AND owner_customer_id=?")
      .bind(tenantId, customerId).run();
    throw error;
  }
  return tenantId;
}

/** Lists only active tenant memberships for a verified customer identity. */
export async function listCustomerTenantMemberships(
  db: CustomerAuthDB,
  identity: CustomerIdentity,
  now = new Date(),
): Promise<CustomerTenantMembership[]> {
  if (identity.status !== "active" || !identity.id) return [];
  const result = await db.prepare(
    `SELECT t.id AS tenant_id,t.name AS tenant_name,m.role
     FROM builder_tenant_memberships m
     JOIN builder_tenants t ON t.id=m.tenant_id
     JOIN builder_customers c ON c.id=m.customer_id AND c.status='active'
     WHERE m.customer_id=? AND m.status='active' AND t.status='active'
       AND EXISTS (
         SELECT 1 FROM builder_subscriptions s
         WHERE s.customer_id=t.owner_customer_id AND s.status='active'
           AND (s.current_period_end IS NULL OR s.current_period_end>?)
       )
     ORDER BY t.created_at,t.id`,
  ).bind(identity.id, now.toISOString()).all<CustomerTenantMembership>();
  return result.results || [];
}

/**
 * Resolves a requested tenant only when the verified customer has an active
 * membership. The requested tenant ID is a selector, never proof of access.
 */
export async function resolveCustomerTenantScope(
  db: CustomerAuthDB,
  identity: CustomerIdentity,
  tenantId: string,
  now = new Date(),
): Promise<CustomerTenantMembership | null> {
  if (identity.status !== "active" || !identity.id || !tenantId.trim()) return null;
  return db.prepare(
    `SELECT t.id AS tenant_id,t.name AS tenant_name,m.role
     FROM builder_tenant_memberships m
     JOIN builder_tenants t ON t.id=m.tenant_id
     JOIN builder_customers c ON c.id=m.customer_id AND c.status='active'
     WHERE m.customer_id=? AND m.tenant_id=?
       AND m.status='active' AND t.status='active'
       AND EXISTS (
         SELECT 1 FROM builder_subscriptions s
         WHERE s.customer_id=t.owner_customer_id AND s.status='active'
           AND (s.current_period_end IS NULL OR s.current_period_end>?)
       )
     LIMIT 1`,
  ).bind(identity.id, tenantId, now.toISOString()).first<CustomerTenantMembership>();
}
