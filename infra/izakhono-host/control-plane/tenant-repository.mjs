// Read-only tenant/project repository for a separately provisioned HOST PostgreSQL database.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertIdentity(userId) {
  if (typeof userId !== "string" || !UUID.test(userId)) {
    const error = new Error("verified-user-identity-required");
    error.code = "HOST_IDENTITY_REQUIRED";
    throw error;
  }
}

export function createTenantRepository(pool) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A PostgreSQL-compatible pool with connect() is required");
  async function withIdentity(userId, operation) {
    assertIdentity(userId);
    const client = await pool.connect();
    let open = false;
    try {
      await client.query("BEGIN"); open = true;
      await client.query("SELECT set_config('app.izakhono.user_id', $1, true)", [userId]);
      const result = await operation(client);
      await client.query("COMMIT"); open = false;
      return result;
    } catch (error) {
      if (open) { try { await client.query("ROLLBACK"); } catch { /* preserve original error */ } }
      throw error;
    } finally { client.release(); }
  }
  return Object.freeze({
    async listTenants(userId) {
      return withIdentity(userId, async client => {
        const result = await client.query(
          "SELECT t.id, t.slug, t.display_name, t.status, t.created_at " +
          "FROM izakhono_host.tenants t WHERE EXISTS (" +
          "SELECT 1 FROM izakhono_host.tenant_memberships m " +
          "WHERE m.tenant_id = t.id AND m.user_id = $1::uuid AND m.status = 'active') " +
          "ORDER BY t.display_name, t.id", [userId]);
        return result.rows;
      });
    },
    async listProjects(userId, tenantId) {
      if (typeof tenantId !== "string" || !UUID.test(tenantId)) {
        const error = new Error("valid-tenant-id-required"); error.code = "HOST_TENANT_ID_INVALID"; throw error;
      }
      return withIdentity(userId, async client => {
        const result = await client.query(
          "SELECT p.id, p.tenant_id, p.slug, p.name, p.status, p.created_at " +
          "FROM izakhono_host.projects p WHERE p.tenant_id = $2::uuid AND EXISTS (" +
          "SELECT 1 FROM izakhono_host.tenant_memberships m " +
          "WHERE m.tenant_id = p.tenant_id AND m.user_id = $1::uuid AND m.status = 'active') " +
          "ORDER BY p.name, p.id", [userId, tenantId]);
        return result.rows;
      });
    }
  });
}