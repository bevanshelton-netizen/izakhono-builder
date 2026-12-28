import assert from 'node:assert/strict';
import {
  createEmailVerificationToken,
  consumeEmailVerificationToken,
  createCustomerTenant,
  listCustomerTenantMemberships,
  resolveCustomerTenantScope,
  hashCustomerPassword,
  validateCustomerPassword,
  verifyCustomerPassword,
} from './customer-auth';

class VerificationDB {
  token: { customerId: string; hash: string; expiresAt: string; usedAt: string | null } | null = null;
  customer = { id: 'customer_test', status: 'pending_verification', verifiedAt: null as string | null };

  prepare(sql: string) {
    let values: unknown[] = [];
    const self = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async run() {
        if (sql.startsWith('INSERT INTO builder_email_verification_tokens')) {
          self.token = {
            customerId: String(values[1]),
            hash: String(values[2]),
            expiresAt: String(values[3]),
            usedAt: null,
          };
        } else if (sql.includes("UPDATE builder_customers SET status='active'")) {
          if (self.customer.id === values[2] && self.customer.status === 'pending_verification') {
            self.customer.status = 'active';
            self.customer.verifiedAt = String(values[0]);
          }
        }
        return {};
      },
      async first<T>() {
        if (sql.includes('UPDATE builder_email_verification_tokens')) {
          if (self.token && self.token.hash === values[1] && !self.token.usedAt && self.token.expiresAt > String(values[2])) {
            self.token.usedAt = String(values[0]);
            return { customer_id: self.token.customerId } as T;
          }
          return null;
        }
        if (sql.includes('SELECT id FROM builder_customers')) {
          return self.customer.status === 'active' && self.customer.verifiedAt === values[1]
            ? { id: self.customer.id } as T
            : null;
        }
        return null;
      },
    };
  }
}

async function testEmailVerification() {
  const db = new VerificationDB();
  const now = new Date('2026-11-06T10:00:00.000Z');
  const issued = await createEmailVerificationToken(db as any, 'customer_test', now);
  assert.match(issued.token, /^[a-f0-9]{64}$/);
  assert.notEqual(db.token?.hash, issued.token);
  assert.equal(issued.expiresAt, '2026-11-06T10:30:00.000Z');
  assert.equal(await consumeEmailVerificationToken(db as any, issued.token, now), 'customer_test');
  assert.equal(db.customer.status, 'active');
  assert.equal(await consumeEmailVerificationToken(db as any, issued.token, now), null);

  const expiredDb = new VerificationDB();
  const expired = await createEmailVerificationToken(expiredDb as any, 'customer_test', now);
  assert.equal(
    await consumeEmailVerificationToken(expiredDb as any, expired.token, new Date(now.getTime() + 31 * 60_000)),
    null,
  );
}

class TenantMembershipDB {
  subscriptionActive = true;
  tenants = new Map<string, { id: string; name: string; owner: string; status: string }>();
  memberships: Array<{ id: string; tenantId: string; customerId: string; role: string; status: string }> = [];

  prepare(sql: string) {
    let values: unknown[] = [];
    const self = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async first<T>() {
        if (sql.includes("SELECT c.id") && sql.includes("FROM builder_customers")) {
          return self.subscriptionActive && values[0] === "customer-active"
            ? { id: "customer-active" } as T
            : null;
        }
        if (sql.includes("FROM builder_tenant_memberships")) {
          const membership = self.memberships.find(item =>
            item.customerId === values[0] && item.tenantId === values[1]
            && item.status === "active" && self.tenants.get(item.tenantId)?.status === "active" && self.subscriptionActive,
          );
          if (!membership) return null;
          const tenant = self.tenants.get(membership.tenantId)!;
          return { tenant_id: tenant.id, tenant_name: tenant.name, role: membership.role } as T;
        }
        return null;
      },
      async all<T>() {
        if (!sql.includes("FROM builder_tenant_memberships")) return { results: [] as T[] };
        const results = self.memberships.filter(item =>
          item.customerId === values[0] && item.status === "active"
          && self.tenants.get(item.tenantId)?.status === "active" && self.subscriptionActive,
        ).map(item => {
          const tenant = self.tenants.get(item.tenantId)!;
          return { tenant_id: tenant.id, tenant_name: tenant.name, role: item.role } as T;
        });
        return { results };
      },
      async run() {
        if (sql.startsWith("INSERT INTO builder_tenants")) {
          self.tenants.set(String(values[0]), {
            id: String(values[0]), name: String(values[1]), owner: String(values[2]), status: "active",
          });
        } else if (sql.startsWith("INSERT INTO builder_tenant_memberships")) {
          self.memberships.push({
            id: String(values[0]), tenantId: String(values[1]), customerId: String(values[2]),
            role: "owner", status: "active",
          });
        } else if (sql.startsWith("DELETE FROM builder_tenants")) {
          self.tenants.delete(String(values[0]));
        }
        return {};
      },
    };
  }
}

async function testTenantMemberships() {
  const db = new TenantMembershipDB();
  const now = new Date("2026-12-29T10:00:00.000Z");
  const tenantId = await createCustomerTenant(db as any, "customer-active", "Example Bank", now);
  const identity = {
    id: "customer-active", email: "owner@example.test", display_name: "Owner",
    organization: "Example Bank", status: "active",
  };
  const memberships = await listCustomerTenantMemberships(db as any, identity);
  assert.equal(memberships.length, 1);
  assert.equal(memberships[0].tenant_id, tenantId);
  assert.equal(memberships[0].role, "owner");
  assert.equal((await resolveCustomerTenantScope(db as any, identity, tenantId))?.tenant_id, tenantId);
  assert.equal(await resolveCustomerTenantScope(db as any, identity, "tenant-not-member"), null);
  assert.deepEqual(await listCustomerTenantMemberships(db as any, { ...identity, status: "suspended" }), []);

  const unpaid = new TenantMembershipDB();
  unpaid.subscriptionActive = false;
  await assert.rejects(
    () => createCustomerTenant(unpaid as any, "customer-active", "Unpaid Tenant", now),
    /active, verified customer subscription/,
  );
  assert.equal(unpaid.tenants.size, 0, "unsubscribed customers must not create tenant records");

  const lapsed = new TenantMembershipDB();
  const lapsedTenant = await createCustomerTenant(lapsed as any, "customer-active", "Lapsed Tenant", now);
  lapsed.subscriptionActive = false;
  assert.deepEqual(await listCustomerTenantMemberships(lapsed as any, identity, now), [], "tenant access ends when the owner's subscription is inactive");
  assert.equal(await resolveCustomerTenantScope(lapsed as any, identity, lapsedTenant, now), null);
}

async function main() {
  await testEmailVerification();
  await testTenantMemberships();
  assert.throws(() => validateCustomerPassword('short'));
  assert.throws(() => validateCustomerPassword('x'.repeat(129)));
  const password = 'IZAKHONO-Customer-Password-2026!';
  const hash = await hashCustomerPassword(password);
  assert.match(hash, /^pbkdf2-sha256\$310000\$/);
  assert.equal(await verifyCustomerPassword(password, hash), true);
  assert.equal(await verifyCustomerPassword('incorrect-password', hash), false);
  assert.equal(await verifyCustomerPassword(password, 'legacy-plaintext'), false);
  console.log('customer auth and email verification tests passed');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
