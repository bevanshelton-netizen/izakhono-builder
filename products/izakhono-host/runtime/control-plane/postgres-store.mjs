import { Pool } from 'pg';

export function createPostgresStore(pool) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new Error('A PostgreSQL pool is required');
  }

  async function loadState() {
    const [sitesResult, deploymentsResult] = await Promise.all([
      pool.query(`
        SELECT id, customer_id, domain, name, source_ref, runtime, deployment_provider,
               provider_project_id, deployment_url, status, ssl_status, canonical_host,
               public_live, acceptance_json, accepted_at, created_at, updated_at
        FROM host_sites ORDER BY created_at, id
      `),
      pool.query(`
        SELECT deployment_json FROM host_deployments
        ORDER BY created_at, id
      `),
    ]);
    return {
      version: 3,
      sites: sitesResult.rows.map(row => ({
        id: row.id,
        ...(row.customer_id ? { customer_id: row.customer_id } : {}),
        domain: row.domain,
        name: row.name,
        source_ref: row.source_ref,
        runtime: row.runtime,
        deployment_provider: row.deployment_provider,
        provider_project_id: row.provider_project_id,
        deployment_url: row.deployment_url,
        status: row.status,
        ssl_status: row.ssl_status,
        canonical_host: row.canonical_host,
        public_live: row.public_live,
        acceptance: row.acceptance_json || {},
        created_at: new Date(row.created_at).toISOString(),
        accepted_at: row.accepted_at ? new Date(row.accepted_at).toISOString() : null,
        updated_at: new Date(row.updated_at).toISOString(),
      })),
      deployments: deploymentsResult.rows.map(row => row.deployment_json),
    };
  }

  async function findSiteByDomain(domain) {
    const result = await pool.query(`
      SELECT id, customer_id, domain, name, source_ref, runtime, deployment_provider,
             provider_project_id, deployment_url, status, ssl_status, canonical_host,
             public_live, acceptance_json, accepted_at, created_at, updated_at
      FROM host_sites
      WHERE domain = $1 OR domain = $2
      ORDER BY CASE WHEN domain = $1 THEN 0 ELSE 1 END
      LIMIT 1
    `, [domain, `www.${domain}`]);
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      ...(row.customer_id ? { customer_id: row.customer_id } : {}),
      domain: row.domain,
      name: row.name,
      source_ref: row.source_ref,
      runtime: row.runtime,
      deployment_provider: row.deployment_provider,
      provider_project_id: row.provider_project_id,
      deployment_url: row.deployment_url,
      status: row.status,
      ssl_status: row.ssl_status,
      canonical_host: row.canonical_host,
      public_live: row.public_live,
      acceptance: row.acceptance_json || {},
      created_at: new Date(row.created_at).toISOString(),
      accepted_at: row.accepted_at ? new Date(row.accepted_at).toISOString() : null,
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }

  async function saveChanges(site, deployment = null) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`
        INSERT INTO host_sites (
          id, customer_id, domain, name, source_ref, runtime, status, public_live,
          acceptance_json, accepted_at, created_at, canonical_host, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$3,CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          customer_id=EXCLUDED.customer_id, domain=EXCLUDED.domain, name=EXCLUDED.name,
          source_ref=EXCLUDED.source_ref, runtime=EXCLUDED.runtime, status=EXCLUDED.status,
          public_live=EXCLUDED.public_live, acceptance_json=EXCLUDED.acceptance_json,
          accepted_at=EXCLUDED.accepted_at, canonical_host=EXCLUDED.canonical_host,
          updated_at=CURRENT_TIMESTAMP
      `, [
        site.id, site.customer_id || null, site.domain, site.name || site.domain,
        site.source_ref || 'internal', site.runtime || 'izakhono-native',
        site.status || 'provisioned', site.public_live === true,
        JSON.stringify(site.acceptance || {}), site.accepted_at || null,
        site.created_at || new Date().toISOString(),
      ]);
      if (deployment) {
        await client.query(`
          INSERT INTO host_deployments(id, site_id, deployment_json, created_at)
          VALUES ($1,$2,$3::jsonb,$4)
          ON CONFLICT (id) DO NOTHING
        `, [
          deployment.id, deployment.site_id, JSON.stringify(deployment),
          deployment.created_at || new Date().toISOString(),
        ]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function saveState(state) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const site of state.sites || []) {
        await client.query(`
          INSERT INTO host_sites (
            id, customer_id, domain, name, source_ref, runtime, status, public_live,
            acceptance_json, accepted_at, created_at, canonical_host, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$3,CURRENT_TIMESTAMP)
          ON CONFLICT (id) DO UPDATE SET
            customer_id=EXCLUDED.customer_id, domain=EXCLUDED.domain, name=EXCLUDED.name,
            source_ref=EXCLUDED.source_ref, runtime=EXCLUDED.runtime, status=EXCLUDED.status,
            public_live=EXCLUDED.public_live, acceptance_json=EXCLUDED.acceptance_json,
            accepted_at=EXCLUDED.accepted_at, canonical_host=EXCLUDED.canonical_host,
            created_at=LEAST(host_sites.created_at, EXCLUDED.created_at), updated_at=CURRENT_TIMESTAMP
        `, [
          site.id, site.customer_id || null, site.domain, site.name || site.domain,
          site.source_ref || 'internal', site.runtime || 'izakhono-native',
          site.status || 'provisioned', site.public_live === true,
          JSON.stringify(site.acceptance || {}), site.accepted_at || null, site.created_at || new Date().toISOString(),
        ]);
      }
      for (const deployment of state.deployments || []) {
        await client.query(`
          INSERT INTO host_deployments(id, site_id, deployment_json, created_at)
          VALUES ($1,$2,$3::jsonb,$4)
          ON CONFLICT (id) DO NOTHING
        `, [
          deployment.id, deployment.site_id, JSON.stringify(deployment),
          deployment.created_at || new Date().toISOString(),
        ]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function listCustomers() {
    const result = await pool.query(`
      SELECT id, legal_name, trading_name, registration_number, primary_contact,
             email, phone, status, created_at, updated_at
      FROM host_customers ORDER BY created_at DESC, id DESC LIMIT 200
    `);
    return result.rows.map(row => ({
      ...row,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
    }));
  }

  async function listJobs() {
    const result = await pool.query(`
      SELECT id, customer_id, job_type, target_id, provider, status, attempts,
             input_json, result_json, created_at, updated_at
      FROM host_jobs ORDER BY created_at DESC, id DESC LIMIT 200
    `);
    return result.rows.map(row => ({
      ...row,
      input_json: JSON.stringify(row.input_json || {}),
      result_json: JSON.stringify(row.result_json || {}),
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
    }));
  }

  async function dashboard() {
    const [customers, domains, sites, jobs, invoices, customer, domain, site] = await Promise.all([
      pool.query('SELECT count(*)::bigint AS n FROM host_customers'),
      pool.query('SELECT count(*)::bigint AS n FROM host_domains'),
      pool.query('SELECT count(*)::bigint AS n FROM host_sites'),
      pool.query("SELECT count(*)::bigint AS n FROM host_jobs WHERE status IN ('queued','running')"),
      pool.query("SELECT count(*)::bigint AS n FROM host_invoices WHERE status='unpaid'"),
      pool.query('SELECT * FROM host_customers ORDER BY created_at DESC, id DESC LIMIT 1'),
      pool.query('SELECT * FROM host_domains ORDER BY created_at DESC, id DESC LIMIT 1'),
      pool.query('SELECT * FROM host_sites ORDER BY created_at DESC, id DESC LIMIT 1'),
    ]);
    return {
      metrics: {
        customers: Number(customers.rows[0].n),
        domains: Number(domains.rows[0].n),
        sites: Number(sites.rows[0].n),
        active_jobs: Number(jobs.rows[0].n),
        unpaid_invoices: Number(invoices.rows[0].n),
      },
      latest: {
        customer: customer.rows[0] || null,
        domain: domain.rows[0] || null,
        site: site.rows[0] || null,
      },
    };
  }

  async function health() {
    await pool.query('SELECT 1');
    return true;
  }

  return { loadState, findSiteByDomain, saveChanges, saveState, listCustomers, listJobs, dashboard, health, close: () => pool.end() };
}

export function createConfiguredPostgresStore(env = process.env) {
  for (const key of ['PGHOST', 'PGDATABASE', 'PGUSER', 'PGPASSWORD']) {
    if (!env[key]) throw new Error(`HOST_STORAGE_DRIVER=postgres requires ${key}`);
  }
  const pool = new Pool({
    host: env.PGHOST,
    port: Number(env.PGPORT || 5432),
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD,
    max: Number(env.PGPOOL_MAX || 10),
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    application_name: 'izakhono-host-control-plane',
  });
  return createPostgresStore(pool);
}
