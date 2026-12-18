const TABLES = Object.freeze({
  events: "field_events",
  territories: "field_territories",
  products: "field_products"
});

// PostgREST treats commas, parentheses and quotes as filter syntax unless the
// scalar is quoted. Escape quoted-string delimiters before URL encoding so
// authenticated tenant/entity identifiers remain a single exact value.
const encodeFilter = value => {
  const scalar = String(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
  return 'eq."' + scalar + '"';
};

export function createPostgrestFieldStore({ url, serviceRoleKey, fetchImpl = fetch } = {}) {
  if (!url || !serviceRoleKey) throw new Error("FIELD_STORAGE_DRIVER=postgres requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  const root = String(url).replace(/\/+$/, "") + "/rest/v1";

  async function request(table, { method = "GET", query = {}, body, prefer } = {}) {
    const target = new URL(root + "/" + table);
    for (const [key, value] of Object.entries(query)) target.searchParams.set(key, value);
    const headers = {
      apikey: serviceRoleKey,
      authorization: "Bearer " + serviceRoleKey,
      accept: "application/json"
    };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (prefer) headers.prefer = prefer;
    const response = await fetchImpl(target, {
      method, headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const error = new Error("FIELD database request failed (" + response.status + ")");
      error.status = response.status;
      error.code = response.status === 409 ? "conflict" : "storage_error";
      error.detail = detail.slice(0, 500);
      throw error;
    }
    if (response.status === 204) return [];
    return response.json();
  }

  function scopeQuery(scope, extra = {}) {
    if (!scope?.tenant_id || !scope?.entity_id || !scope?.platform_id) {
      throw new Error("FIELD database access requires tenant, entity and platform scope");
    }
    return {
      tenant_id: encodeFilter(scope.tenant_id),
      entity_id: encodeFilter(scope.entity_id),
      platform_id: encodeFilter(scope.platform_id),
      ...extra
    };
  }

  return {
    async listEvents(scope) {
      const rows = await request(TABLES.events, {
        query: scopeQuery(scope, { select: "event_id,event_type,actor_id,payload,received_at,state", order: "received_at.desc", limit: "5000" })
      });
      return rows.map(row => ({
        tenant_id: scope.tenant_id, entity_id: scope.entity_id, platform_id: scope.platform_id,
        event_id: row.event_id, event_type: row.event_type, actor_id: row.actor_id,
        payload: row.payload, received_at: row.received_at, state: row.state
      }));
    },
    async listProducts(scope) {
      const rows = await request(TABLES.products, {
        query: scopeQuery(scope, { select: "id,sku,name,currency,price_minor,stock_on_hand,active,source,created_by,created_at", active: "eq.true", order: "name.asc", limit: "5000" })
      });
      return rows.map(row => ({
        id: row.id, sku: row.sku, name: row.name, currency: row.currency,
        priceMinor: Number(row.price_minor), stockOnHand: row.stock_on_hand === null ? null : Number(row.stock_on_hand),
        active: row.active, source: row.source, createdBy: row.created_by, createdAt: row.created_at
      }));
    },
    async createProduct(scope, product) {
      const rows = await request(TABLES.products, {
        method: "POST",
        query: { select: "id,sku,name,currency,price_minor,stock_on_hand,active,source,created_by,created_at" },
        prefer: "return=representation",
        body: [{
          ...scope, sku: product.sku, name: product.name, currency: product.currency,
          price_minor: product.priceMinor, stock_on_hand: product.stockOnHand,
          active: true, source: product.source, created_by: product.createdBy
        }]
      });
      return rows[0] ? {
        id: rows[0].id, sku: rows[0].sku, name: rows[0].name, currency: rows[0].currency,
        priceMinor: Number(rows[0].price_minor), stockOnHand: rows[0].stock_on_hand === null ? null : Number(rows[0].stock_on_hand),
        active: rows[0].active, source: rows[0].source, createdBy: rows[0].created_by, createdAt: rows[0].created_at
      } : null;
    },
    async listTerritories(scope) {
      const rows = await request(TABLES.territories, {
        query: scopeQuery(scope, { select: "id,name,rep_id,polygon,start_location,active,created_by,created_at", order: "name.asc", limit: "5000" })
      });
      return rows.map(row => ({
        id: row.id, name: row.name, repId: row.rep_id, polygon: row.polygon,
        startLocation: row.start_location, active: row.active, createdBy: row.created_by, createdAt: row.created_at
      }));
    },
    async createTerritory(scope, territory) {
      const rows = await request(TABLES.territories, {
        method: "POST",
        query: { select: "id,name,rep_id,polygon,start_location,active,created_by,created_at" },
        prefer: "return=representation",
        body: [{
          ...scope, name: territory.name, rep_id: territory.repId, polygon: territory.polygon,
          start_location: territory.startLocation, active: true, created_by: territory.createdBy
        }]
      });
      return rows[0] ? {
        id: rows[0].id, name: rows[0].name, repId: rows[0].rep_id, polygon: rows[0].polygon,
        startLocation: rows[0].start_location, active: rows[0].active, createdBy: rows[0].created_by, createdAt: rows[0].created_at
      } : null;
    },
    async deleteTerritory(scope, id) {
      const rows = await request(TABLES.territories, {
        method: "DELETE",
        query: scopeQuery(scope, { id: encodeFilter(id), select: "id" }),
        prefer: "return=representation"
      });
      return rows.length > 0;
    },
    async syncEvents(scope, events, actorId) {
      if (!events.length) return [];
      return request(TABLES.events, {
        method: "POST",
        query: { on_conflict: "tenant_id,entity_id,platform_id,event_id", select: "event_id" },
        prefer: "resolution=ignore-duplicates,return=representation",
        body: events.map(event => ({
          ...scope, event_id: event.id, event_type: event.type, actor_id: actorId,
          payload: event.payload, state: "accepted"
        }))
      });
    }
  };
}
