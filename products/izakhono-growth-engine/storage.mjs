import fs from "node:fs/promises";
import path from "node:path";

const asArray = value => Array.isArray(value) ? value : [];
const parse = value => {
  if (typeof value === "string") return JSON.parse(value);
  return value && typeof value === "object" ? value : {};
};

export async function createGrowthStore({ mode = "json", databaseUrl = "", dataDir, entityId = "izakhono-africa", pool: suppliedPool } = {}) {
  if (mode !== "json" && mode !== "postgres") throw new Error("GROWTH_STORAGE must be json or postgres");
  if (mode === "postgres" && !databaseUrl && !suppliedPool) throw new Error("DATABASE_URL is required when GROWTH_STORAGE=postgres");

  if (mode === "json") {
    const files = {
      leads: path.join(dataDir, "leads.json"),
      revenue: path.join(dataDir, "revenue-events.json"),
      orders: path.join(dataDir, "ikhokha-orders.json"),
      audit: path.join(dataDir, "audit-events.json")
    };
    await fs.mkdir(dataDir, { recursive: true });
    async function read(file) {
      try {
        const value = JSON.parse(await fs.readFile(file, "utf8"));
        return asArray(value);
      } catch (error) {
        if (error.code === "ENOENT") return [];
        throw error;
      }
    }
    async function write(file, rows) {
      const temporary = file + ".tmp";
      await fs.writeFile(temporary, JSON.stringify(asArray(rows), null, 2), { mode: 0o600 });
      await fs.rename(temporary, file);
    }
    async function storeAudit(event) {
      const events = await read(files.audit);
      events.push({ ...event, entity_id: entityId, occurred_at: event.occurred_at || new Date().toISOString() });
      await write(files.audit, events);
    }
    return {
      mode,
      async initialize() {},
      readLeads: () => read(files.leads),
      writeLeads: rows => write(files.leads, rows),
      readRevenueEvents: () => read(files.revenue),
      writeRevenueEvents: rows => write(files.revenue, rows),
      readIkOrders: () => read(files.orders),
      writeIkOrders: rows => write(files.orders, rows),
      async recordAuditEvent(event) {
        const events = await read(files.audit);
        events.push({ ...event, entity_id: entityId, occurred_at: event.occurred_at || new Date().toISOString() });
        await write(files.audit, events);
      },
      async recordVerifiedPayment({ externalTransactionId, paylinkId, eventId, recordedAt }) {
        const orders = await read(files.orders);
        const order = orders.find(row => row.external_transaction_id === externalTransactionId && row.paylink_id === paylinkId);
        if (!order) return { found: false };
        const wasPaid = order.status === "paid";
        order.status = "paid";
        order.provider_status = "SUCCESS";
        order.paid_at = order.paid_at || recordedAt;
        order.updated_at = recordedAt;
        const events = await read(files.revenue);
        const exists = events.some(row => row.property === order.property && row.type === "sale" && row.payment_reference === order.external_transaction_id);
        if (!exists) events.push({ id: eventId, property: order.property, offer: order.offer, type: "sale", amount_minor: order.amount_minor, currency: order.currency, payment_reference: order.external_transaction_id, verification_status: "provider_confirmed", public_consent: false, public_message: "", recorded_at: recordedAt, provider: "iKhokha", provider_payment_id: order.paylink_id });
        await write(files.orders, orders);
        if (!exists) await write(files.revenue, events);
        await storeAudit({ actor_type: "provider", action: "payment.verified", resource_type: "payment_order", resource_id: order.id, details: { provider: "iKhokha", property: order.property, duplicate: exists }, occurred_at: recordedAt });
        return { found: true, duplicate: wasPaid && exists, order };
      },
      async markPaymentFailed({ externalTransactionId, paylinkId, status, updatedAt }) {
        const orders = await read(files.orders);
        const order = orders.find(row => row.external_transaction_id === externalTransactionId && row.paylink_id === paylinkId);
        if (!order) return { found: false };
        if (order.status !== "paid") {
          order.status = "failed";
          order.provider_status = status;
          order.updated_at = updatedAt;
          await write(files.orders, orders);
          await storeAudit({ actor_type: "provider", action: "payment.failed", resource_type: "payment_order", resource_id: order.id, details: { provider: "iKhokha", status }, occurred_at: updatedAt });
        }
        return { found: true, status: order.status };
      },
      async close() {}
    };
  }

  const pg = suppliedPool ? null : await import("pg");
  const pool = suppliedPool || new pg.Pool({
    connectionString: databaseUrl,
    max: Number(process.env.GROWTH_PG_POOL_MAX || 5),
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    application_name: "izakhono-growth-engine",
    ssl: process.env.GROWTH_PG_SSL === "disable" ? false : { rejectUnauthorized: true }
  });

  async function initialize() {
    await pool.query("SELECT 1");
    const result = await pool.query(
      "SELECT to_regclass('public.growth_payment_orders') AS orders, to_regclass('public.growth_revenue_events') AS revenue, to_regclass('public.growth_leads') AS leads"
    );
    const row = result.rows?.[0] || {};
    if (!row.orders || !row.revenue || !row.leads) {
      throw new Error("Growth Engine PostgreSQL schema is not applied; run db/001_growth_engine.sql before startup");
    }
  }

  async function readLeads() {
    const result = await pool.query(
      "SELECT payload FROM growth_leads WHERE entity_id = $1 ORDER BY created_at ASC", [entityId]
    );
    return result.rows.map(row => parse(row.payload));
  }
  async function writeLeads(rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const lead of asArray(rows)) {
        await client.query(
          `INSERT INTO growth_leads
            (id, entity_id, campaign_slug, product_slug, name, company, email, phone, message,
             contact_consent, crm_status, crm_attempts, crm_next_retry_at, created_at, updated_at, payload)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,COALESCE($14::timestamptz,now()),now(),$15::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             name=EXCLUDED.name, company=EXCLUDED.company, email=EXCLUDED.email, phone=EXCLUDED.phone,
             message=EXCLUDED.message, contact_consent=EXCLUDED.contact_consent,
             crm_status=EXCLUDED.crm_status, crm_attempts=EXCLUDED.crm_attempts,
             crm_next_retry_at=EXCLUDED.crm_next_retry_at, updated_at=now(), payload=EXCLUDED.payload
           WHERE growth_leads.entity_id = EXCLUDED.entity_id`,
          [lead.id, entityId, lead.campaign || "", lead.product || "", lead.name || "", lead.company || "",
            lead.email || "", lead.phone || "", lead.message || "", lead.consent === true,
            lead.crm_status || "queued", Number(lead.crm_attempts) || 0, lead.crm_next_retry_at || null,
            lead.created_at || null, JSON.stringify(lead)]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function readRevenueEvents() {
    const result = await pool.query(
      "SELECT id, property_slug, offer, event_type, amount_minor, currency, payment_reference, verification_status, provider, provider_payment_id, public_consent, public_message, recorded_at, metadata FROM growth_revenue_events WHERE entity_id = $1 ORDER BY recorded_at ASC",
      [entityId]
    );
    return result.rows.map(row => ({
      ...parse(row.metadata), id: row.id, property: row.property_slug, offer: row.offer,
      type: row.event_type, amount_minor: Number(row.amount_minor), currency: row.currency.trim(),
      payment_reference: row.payment_reference,
      verification_status: row.verification_status === "pending" ? "awaiting_confirmation" : row.verification_status,
      provider: row.provider, provider_payment_id: row.provider_payment_id,
      public_consent: row.public_consent, public_message: row.public_message,
      recorded_at: row.recorded_at instanceof Date ? row.recorded_at.toISOString() : row.recorded_at
    }));
  }
  async function writeRevenueEvents(rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const event of asArray(rows)) {
        const verification = event.verification_status === "awaiting_confirmation" ? "pending" : event.verification_status;
        await client.query(
          `INSERT INTO growth_revenue_events
            (id, entity_id, property_slug, offer, event_type, amount_minor, currency, payment_reference,
             verification_status, provider, provider_payment_id, public_consent, public_message, recorded_at, metadata)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,COALESCE($14::timestamptz,now()),$15::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             offer=EXCLUDED.offer, verification_status=EXCLUDED.verification_status,
             provider=EXCLUDED.provider, provider_payment_id=EXCLUDED.provider_payment_id,
             public_consent=EXCLUDED.public_consent, public_message=EXCLUDED.public_message,
             metadata=EXCLUDED.metadata
           WHERE growth_revenue_events.entity_id = EXCLUDED.entity_id`,
          [event.id, entityId, event.property, event.offer || "unspecified", event.type,
            event.amount_minor, event.currency || "ZAR", event.payment_reference,
            verification || "pending", event.provider || null, event.provider_payment_id || null,
            event.public_consent === true, event.public_message || "", event.recorded_at || null,
            JSON.stringify(event)]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function readIkOrders() {
    const result = await pool.query(
      "SELECT id, property_slug, offer, amount_minor, currency, external_transaction_id, paylink_id, paylink_url, status, provider_status, created_at, updated_at, paid_at, metadata FROM growth_payment_orders WHERE entity_id = $1 ORDER BY created_at ASC",
      [entityId]
    );
    return result.rows.map(row => ({
      ...parse(row.metadata), id: row.id, property: row.property_slug, offer: row.offer,
      amount_minor: Number(row.amount_minor), currency: row.currency.trim(),
      external_transaction_id: row.external_transaction_id, paylink_id: row.paylink_id,
      paylink_url: row.paylink_url, status: row.status, provider_status: row.provider_status,
      created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
      updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
      paid_at: row.paid_at instanceof Date ? row.paid_at.toISOString() : row.paid_at
    }));
  }
  async function writeIkOrders(rows) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const order of asArray(rows)) {
        await client.query(
          `INSERT INTO growth_payment_orders
            (id, entity_id, property_slug, offer, amount_minor, currency, external_transaction_id,
             paylink_id, paylink_url, status, provider_status, created_at, updated_at, paid_at, metadata)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE($12::timestamptz,now()),now(),$13::timestamptz,$14::jsonb)
           ON CONFLICT (id) DO UPDATE SET
             status=EXCLUDED.status, provider_status=EXCLUDED.provider_status,
             updated_at=now(), paid_at=EXCLUDED.paid_at, metadata=EXCLUDED.metadata
           WHERE growth_payment_orders.entity_id = EXCLUDED.entity_id`,
          [order.id, entityId, order.property, order.offer || "", order.amount_minor, order.currency || "ZAR",
            order.external_transaction_id, order.paylink_id, order.paylink_url, order.status || "pending",
            order.provider_status || null, order.created_at || null, order.paid_at || null, JSON.stringify(order)]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function recordAuditEvent(event) {
    await pool.query(
      "INSERT INTO growth_audit_log (entity_id, actor_type, actor_id, action, resource_type, resource_id, occurred_at, request_id, details) VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,now()),$8,$9::jsonb)",
      [entityId, event.actor_type || "system", event.actor_id || null, event.action, event.resource_type, event.resource_id, event.occurred_at || null, event.request_id || null, JSON.stringify(event.details || {})]
    );
  }

  async function recordVerifiedPayment({ externalTransactionId, paylinkId, eventId, recordedAt }) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query(
        "SELECT * FROM growth_payment_orders WHERE entity_id=$1 AND external_transaction_id=$2 AND paylink_id=$3 FOR UPDATE",
        [entityId, externalTransactionId, paylinkId]
      );
      const order = selected.rows?.[0];
      if (!order) { await client.query("ROLLBACK"); return { found: false }; }
      const wasPaid = order.status === "paid";
      if (!wasPaid) {
        await client.query(
          "UPDATE growth_payment_orders SET status='paid', provider_status='SUCCESS', paid_at=COALESCE(paid_at,$4::timestamptz), updated_at=now() WHERE entity_id=$1 AND external_transaction_id=$2 AND paylink_id=$3",
          [entityId, externalTransactionId, paylinkId, recordedAt]
        );
      }
      const inserted = await client.query(
        `INSERT INTO growth_revenue_events
          (id, entity_id, property_slug, offer, event_type, amount_minor, currency, payment_reference,
           verification_status, provider, provider_payment_id, public_consent, public_message, recorded_at, metadata)
         VALUES ($1,$2,$3,$4,'sale',$5,$6,$7,'provider_confirmed','iKhokha',$8,false,'',$9::timestamptz,$10::jsonb)
         ON CONFLICT (entity_id, property_slug, event_type, payment_reference) DO NOTHING
         RETURNING id`,
        [eventId, entityId, order.property_slug, order.offer, order.amount_minor, order.currency,
          order.external_transaction_id, order.paylink_id, recordedAt,
          JSON.stringify({ provider: "iKhokha", provider_payment_id: order.paylink_id })]
      );
      await client.query(
        "INSERT INTO growth_audit_log (entity_id, actor_type, action, resource_type, resource_id, occurred_at, details) VALUES ($1,'provider','payment.verified','payment_order',$2,$3::timestamptz,$4::jsonb)",
        [entityId, order.id, recordedAt, JSON.stringify({ provider: "iKhokha", property: order.property_slug, duplicate: (inserted.rowCount || 0) === 0 })]
      );
      await client.query("COMMIT");
      return { found: true, duplicate: wasPaid && (inserted.rowCount || 0) === 0 };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function markPaymentFailed({ externalTransactionId, paylinkId, status, updatedAt }) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query(
        "SELECT id, status FROM growth_payment_orders WHERE entity_id=$1 AND external_transaction_id=$2 AND paylink_id=$3 FOR UPDATE",
        [entityId, externalTransactionId, paylinkId]
      );
      const order = selected.rows?.[0];
      if (!order) { await client.query("ROLLBACK"); return { found: false }; }
      if (order.status !== "paid") {
        await client.query(
          "UPDATE growth_payment_orders SET status='failed', provider_status=$4, updated_at=$5::timestamptz WHERE entity_id=$1 AND external_transaction_id=$2 AND paylink_id=$3",
          [entityId, externalTransactionId, paylinkId, status, updatedAt]
        );
        await client.query(
          "INSERT INTO growth_audit_log (entity_id, actor_type, action, resource_type, resource_id, occurred_at, details) VALUES ($1,'provider','payment.failed','payment_order',$2,$3::timestamptz,$4::jsonb)",
          [entityId, order.id, updatedAt, JSON.stringify({ provider: "iKhokha", status })]
        );
      }
      await client.query("COMMIT");
      return { found: true, status: order.status === "paid" ? "paid" : "failed" };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    mode, initialize, readLeads, writeLeads, readRevenueEvents, writeRevenueEvents,
    readIkOrders, writeIkOrders, recordAuditEvent, recordVerifiedPayment, markPaymentFailed,
    close: () => pool.end()
  };
}
