import crypto from 'node:crypto';

function validateSlug(value) {
  if (typeof value !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value)) {
    throw new TypeError('slug must be a lowercase DNS-style identifier (1-63 characters)');
  }
  return value;
}
function validateName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 160) {
    throw new TypeError('name must contain 1-160 characters');
  }
  return value.trim();
}
async function transaction(pool, callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

/**
 * PostgreSQL persistence primitives. This module is intentionally not wired
 * into public HTTP routes until FORTRESS verification, tenant authorization,
 * deployment config and database operations have passed integration review.
 */
export function createCloudPostgresStore(pool, { clock = () => new Date() } = {}) {
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('A PostgreSQL Pool is required');

  async function appendAudit(client, { tenantId, projectId = null, actorPrincipalId, action, outcome = 'success', evidence = {} }) {
    await client.query(
      `INSERT INTO cloud_audit_events
        (tenant_id, project_id, actor_principal_id, action, outcome, evidence_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [tenantId, projectId, actorPrincipalId, action, outcome, JSON.stringify(evidence)]
    );
  }

  return Object.freeze({
    async createTenant({ slug, name, actorPrincipalId }) {
      slug = validateSlug(slug);
      name = validateName(name);
      if (typeof actorPrincipalId !== 'string' || !actorPrincipalId.trim()) throw new TypeError('actorPrincipalId is required');
      return transaction(pool, async client => {
        const inserted = await client.query(
          'INSERT INTO cloud_tenants (slug, name) VALUES ($1, $2) RETURNING id, slug, name, status, created_at',
          [slug, name]
        );
        const tenant = inserted.rows[0];
        await appendAudit(client, { tenantId: tenant.id, actorPrincipalId, action: 'tenant.created', evidence: { tenantSlug: slug } });
        return tenant;
      });
    },

    async createProject({ tenantId, slug, name, actorPrincipalId }) {
      if (typeof tenantId !== 'string' || !tenantId.trim()) throw new TypeError('tenantId is required');
      slug = validateSlug(slug);
      name = validateName(name);
      if (typeof actorPrincipalId !== 'string' || !actorPrincipalId.trim()) throw new TypeError('actorPrincipalId is required');
      return transaction(pool, async client => {
        const inserted = await client.query(
          `INSERT INTO cloud_projects (tenant_id, slug, name)
           VALUES ($1, $2, $3)
           RETURNING id, tenant_id, slug, name, status, created_at`,
          [tenantId, slug, name]
        );
        const project = inserted.rows[0];
        await client.query(
          `INSERT INTO cloud_environments (project_id, slug, kind)
           VALUES ($1, 'development', 'development'),
                  ($1, 'preview', 'preview'),
                  ($1, 'staging', 'staging'),
                  ($1, 'production', 'production')`,
          [project.id]
        );
        await appendAudit(client, { tenantId, projectId: project.id, actorPrincipalId, action: 'project.created', evidence: { projectSlug: slug } });
        return project;
      });
    },

    async resolveMembership({ principalId, tenantId, projectId, allowedRoles = [] }) {
      if (![principalId, tenantId, projectId].every(value => typeof value === 'string' && value.trim())) return null;
      const result = await pool.query(
        `SELECT m.id AS membership_id, m.tenant_id, m.principal_id, m.role, m.status,
                p.id AS project_id, p.status AS project_status, t.status AS tenant_status
           FROM cloud_memberships m
           JOIN cloud_membership_projects mp
             ON mp.membership_id = m.id AND mp.tenant_id = m.tenant_id
           JOIN cloud_projects p
             ON p.id = mp.project_id AND p.tenant_id = mp.tenant_id
           JOIN cloud_tenants t ON t.id = m.tenant_id
          WHERE m.principal_id = $1
            AND m.tenant_id = $2
            AND p.id = $3
            AND m.status = 'active'
            AND p.status = 'active'
            AND t.status = 'active'
            AND (cardinality($4::text[]) = 0 OR m.role = ANY($4::text[]))
          LIMIT 1`,
        [principalId, tenantId, projectId, allowedRoles]
      );
      return result.rows[0] || null;
    },

    async appendAuditEvent(event) {
      return transaction(pool, async client => {
        await appendAudit(client, event);
        return { recorded: true };
      });
    }
  });
}

export function createIdempotencyRequestHash(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
