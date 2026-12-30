import assert from "node:assert/strict";
import { customerAuthRoute } from "./customer-api";
import { hashCustomerPassword, type CustomerAuthDB, type CustomerAuthStatement } from "./customer-auth";

class ApiDB implements CustomerAuthDB {
  customer = {
    id: "customer_api_test",
    email: "customer@example.test",
    display_name: "Customer",
    organization: "Example",
    status: "active",
    password_hash: "",
  };
  attempts = new Map<string, number>();
  sessions = new Map<string, { customerId: string; expiresAt: string; revokedAt: string | null }>();

  prepare(sql: string): CustomerAuthStatement {
    let values: unknown[] = [];
    const self = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async first<T>() {
        if (sql.includes("INSERT INTO builder_customer_auth_limits")) {
          const key = String(values[0]);
          const count = (self.attempts.get(key) || 0) + 1;
          self.attempts.set(key, count);
          return { attempts: count } as T;
        }
        if (sql.startsWith("SELECT id,email,display_name,organization,status,password_hash")) {
          return values[0] === self.customer.email ? { ...self.customer } as T : null;
        }
        if (sql.includes("FROM builder_customer_sessions s")) {
          const row = [...self.sessions.entries()].find(([hash, session]) =>
            hash === values[0] && !session.revokedAt && session.expiresAt > String(values[1]),
          );
          if (!row || self.customer.status !== "active") return null;
          return { ...self.customer, session_id: "session-id" } as T;
        }
        return null;
      },
      async all<T>() {
        if (sql.includes("FROM builder_tenant_memberships")) return { results: [] as T[] };
        return { results: [] as T[] };
      },
      async run() {
        if (sql.startsWith("INSERT INTO builder_customer_sessions")) {
          self.sessions.set(String(values[2]), {
            customerId: String(values[1]),
            expiresAt: String(values[3]),
            revokedAt: null,
          });
        } else if (sql.startsWith("UPDATE builder_customer_sessions SET revoked_at")) {
          const row = self.sessions.get(String(values[1]));
          if (row) row.revokedAt = String(values[0]);
        }
        return {};
      },
    };
  }
}

function request(path: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Request("https://builder.example.test" + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json", origin: "https://builder.example.test" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function main() {
  const db = new ApiDB();
  db.customer.password_hash = await hashCustomerPassword("IZAKHONO-Customer-Password-2026!");
  const env = { DB: db };

  const blocked = await customerAuthRoute(
    request("/api/customer/session", "POST", { email: db.customer.email, password: "wrong-password" }, { origin: "https://attacker.example" }),
    env,
  );
  assert.equal(blocked?.status, 403, "cross-origin sign-in is rejected");

  const login = await customerAuthRoute(
    request("/api/customer/session", "POST", { email: db.customer.email, password: "IZAKHONO-Customer-Password-2026!" }),
    env,
  );
  assert.equal(login?.status, 200);
  const cookie = login?.headers.get("set-cookie") || "";
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  const token = decodeURIComponent(cookie.split(";")[0].split("=").slice(1).join("="));
  assert.match(token, /^[a-f0-9]{64}$/);

  const me = await customerAuthRoute(
    request("/api/customer/session", "GET", undefined, { cookie: "__Host-izakhono_customer=" + token }),
    env,
  );
  assert.equal(me?.status, 200);
  const meData = await me!.json() as any;
  assert.equal(meData.customer.id, db.customer.id);

  const logout = await customerAuthRoute(
    request("/api/customer/session", "DELETE", undefined, {
      origin: "https://builder.example.test",
      cookie: "__Host-izakhono_customer=" + token,
    }),
    env,
  );
  assert.equal(logout?.status, 200);
  const expired = await customerAuthRoute(
    request("/api/customer/session", "GET", undefined, { cookie: "__Host-izakhono_customer=" + token }),
    env,
  );
  assert.equal(expired?.status, 401);

  const oversized = await customerAuthRoute(
    request("/api/customer/session", "POST", {
      email: db.customer.email,
      password: "x".repeat(5000),
    }),
    env,
  );
  assert.equal(oversized?.status, 413, "streamed JSON body limit applies even without Content-Length");

  const throttled = new ApiDB();
  throttled.customer.password_hash = db.customer.password_hash;
  for (let i = 0; i < 8; i++) {
    const response = await customerAuthRoute(
      request("/api/customer/session", "POST", { email: throttled.customer.email, password: "incorrect-password" }),
      { DB: throttled },
    );
    assert.equal(response?.status, 401);
  }
  const limited = await customerAuthRoute(
    request("/api/customer/session", "POST", { email: throttled.customer.email, password: "incorrect-password" }),
    { DB: throttled },
  );
  assert.equal(limited?.status, 429, "ninth attempt inside the durable window is throttled");

  const noSession = await customerAuthRoute(request("/api/customer/tenants", "GET"), env);
  assert.equal(noSession?.status, 401);
  console.log("customer session API tests passed");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
