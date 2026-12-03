import crypto from 'node:crypto';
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

  async function onboardCustomer(input, idempotencyKey = null) {
    const normalized = {
      legal_name: input.legal_name,
      trading_name: input.trading_name || '',
      domain: input.domain,
      email: input.email || '',
      phone: input.phone || '',
      registrar: 'pending-owned-registrar',
      dns_provider: 'pending-owned-dns',
      source_ref: input.source_ref || 'internal',
    };
    const requestHash = crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (idempotencyKey) {
        const inserted = await client.query(`
          INSERT INTO host_idempotency_keys(key, operation, request_hash, expires_at)
          VALUES ($1, 'customer.onboard', $2, CURRENT_TIMESTAMP + INTERVAL '24 hours')
          ON CONFLICT (key) DO NOTHING
          RETURNING key
        `, [idempotencyKey, requestHash]);
        if (!inserted.rowCount) {
          const existing = await client.query(
            'SELECT operation, request_hash, response_status, response_json, expires_at FROM host_idempotency_keys WHERE key=$1 FOR UPDATE',
            [idempotencyKey],
          );
          const prior = existing.rows[0];
          if (prior && new Date(prior.expires_at).getTime() > Date.now()) {
            if (prior.operation !== 'customer.onboard' || prior.request_hash !== requestHash) {
              const error = new Error('idempotency_key_reused_with_different_request');
              error.statusCode = 409;
              throw error;
            }
            if (prior.response_json) {
              await client.query('COMMIT');
              return { status: prior.response_status || 201, body: prior.response_json, replayed: true };
            }
            const error = new Error('idempotency_request_incomplete');
            error.statusCode = 409;
            throw error;
          }
          await client.query(`
            UPDATE host_idempotency_keys
            SET operation='customer.onboard', request_hash=$2, response_status=NULL,
                response_json=NULL, created_at=CURRENT_TIMESTAMP,
                expires_at=CURRENT_TIMESTAMP + INTERVAL '24 hours'
            WHERE key=$1
          `, [idempotencyKey, requestHash]);
        }
      }

      const uid = prefix => `${prefix}_${crypto.randomUUID().replaceAll('-', '')}`;
      const customerId = uid('cus');
      const domainId = uid('dom');
      const siteId = uid('site');
      const invoiceId = uid('inv');
      const invoiceNumber = `IZH-${normalized.domain.split('.')[0].toUpperCase()}-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${crypto.randomInt(100,1000)}`;
      const mailboxNames = ['info','calvin','projects','diamonds','tenders'];
      await client.query(
        'INSERT INTO host_customers(id,legal_name,trading_name,email,phone) VALUES($1,$2,$3,$4,$5)',
        [customerId, normalized.legal_name, normalized.trading_name, normalized.email, normalized.phone],
      );
      await client.query(`
        INSERT INTO host_domains(id,customer_id,domain,registrar,dns_provider,verification_status)
        VALUES($1,$2,$3,$4,$5,'pending')
      `, [domainId, customerId, normalized.domain, normalized.registrar, normalized.dns_provider]);
      await client.query(`
        INSERT INTO host_sites(id,customer_id,domain_id,domain,name,deployment_provider,canonical_host,status,ssl_status,source_ref)
        VALUES($1,$2,$3,$4,$4,'izakhono-native',$4,'planned','pending',$5)
      `, [siteId, customerId, domainId, normalized.domain, normalized.source_ref]);
      await client.query(
        "INSERT INTO host_subscriptions(id,customer_id,plan_id,status) VALUES($1,$2,'plan_business','pending')",
        [uid('sub'), customerId],
      );
      await client.query(`
        INSERT INTO host_invoices(id,customer_id,invoice_number,amount_cents,currency,status)
        VALUES($1,$2,$3,54800,'ZAR','unpaid')
      `, [invoiceId, customerId, invoiceNumber]);
      const dnsInput = { domain: normalized.domain, records: [], reason: 'Owned DNS edge addresses are not configured' };
      await client.query(`
        INSERT INTO host_jobs(id,customer_id,job_type,target_id,provider,input_json)
        VALUES($1,$2,'dns_apply',$3,'pending-owned-dns',$4::jsonb)
      `, [uid('job'), customerId, domainId, JSON.stringify(dnsInput)]);
      await client.query(`
        INSERT INTO host_jobs(id,customer_id,job_type,target_id,provider,input_json)
        VALUES($1,$2,'site_provision',$3,'izakhono-native',$4::jsonb)
      `, [uid('job'), customerId, siteId, JSON.stringify({ domain: normalized.domain, source_ref: normalized.source_ref, site_id: siteId })]);
      await client.query(`
        INSERT INTO host_jobs(id,customer_id,job_type,target_id,provider,input_json)
        VALUES($1,$2,'ssl_verify',$3,'izakhono-edge',$4::jsonb)
      `, [uid('job'), customerId, siteId, JSON.stringify({ domain: normalized.domain })]);
      for (const mailbox of mailboxNames) {
        await client.query(`
          INSERT INTO host_mailboxes(id,customer_id,domain_id,address,provider,status)
          VALUES($1,$2,$3,$4,'izakhono-mail','planned')
        `, [uid('mb'), customerId, domainId, `${mailbox}@${normalized.domain}`]);
      }
      await client.query(`
        INSERT INTO host_audit_events(id,customer_id,event_type,actor,detail_json)
        VALUES($1,$2,'customer.onboarded','owner',$3::jsonb)
      `, [uid('evt'), customerId, JSON.stringify({ domain: normalized.domain, invoice_number: invoiceNumber, plan: 'business', runtime: 'izakhono-native' })]);

      const response = {
        ok: true, customer_id: customerId, domain_id: domainId, site_id: siteId,
        invoice_id: invoiceId, invoice_number: invoiceNumber, amount_zar: 548,
        monthly_zar: 249, mailboxes: mailboxNames.map(name => `${name}@${normalized.domain}`),
        next_gates: ['cleared payment','owned DNS verification','native site provision','HTTPS/SSL verification','mail provider activation'],
      };
      if (idempotencyKey) {
        await client.query(`
          UPDATE host_idempotency_keys
          SET response_status=201, response_json=$2::jsonb
          WHERE key=$1
        `, [idempotencyKey, JSON.stringify(response)]);
      }
      await client.query('COMMIT');
      return { status: 201, body: response, replayed: false };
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

  async function listDomains() {
    const result = await pool.query(`
      SELECT id, customer_id, domain, registrar, dns_provider, verification_status,
             created_at, updated_at
      FROM host_domains ORDER BY created_at DESC, id DESC LIMIT 200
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

  async function updateJobStatus(jobId, status, result = {}) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT id, customer_id, job_type FROM host_jobs WHERE id=$1 FOR UPDATE', [jobId]);
      if (!current.rowCount) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        'UPDATE host_jobs SET status=$2, result_json=$3::jsonb, updated_at=CURRENT_TIMESTAMP WHERE id=$1',
        [jobId, status, JSON.stringify(result)],
      );
      await client.query(`
        INSERT INTO host_audit_events(id,customer_id,event_type,actor,detail_json)
        VALUES($1,$2,'job.status_changed','owner',$3::jsonb)
      `, [
        `evt_${crypto.randomUUID().replaceAll('-', '')}`,
        current.rows[0].customer_id,
        JSON.stringify({ job_id: jobId, job_type: current.rows[0].job_type, status }),
      ]);
      const updated = await client.query('SELECT * FROM host_jobs WHERE id=$1', [jobId]);
      await client.query('COMMIT');
      const row = updated.rows[0];
      return {
        ...row,
        input_json: JSON.stringify(row.input_json || {}),
        result_json: JSON.stringify(row.result_json || {}),
        created_at: new Date(row.created_at).toISOString(),
        updated_at: new Date(row.updated_at).toISOString(),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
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

  return { loadState, findSiteByDomain, saveChanges, saveState, listCustomers, listDomains, listJobs, dashboard, onboardCustomer, updateJobStatus, health, close: () => pool.end() };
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
