-- Isolated schema-contract fixture for Provisioner security migration tests.
-- This is deliberately NOT a copy of the full production schema or migration history.
-- Columns below were read from the live catalog (schema only); no customer rows are used.
-- The fixture supplies only the tables and predecessor RPC signatures required to
-- compile and test the Provisioner migrations listed in the CI workflow.

create extension if not exists pgtap with schema extensions;

create table public.host_tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null,
  status text not null default 'active',
  branding jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  owner_id uuid
);

create table public.izakhono_cash_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  external_transaction_id text not null unique,
  product_code text not null,
  amount_cents integer not null,
  currency text not null default 'ZAR',
  status text not null default 'pending',
  payment_provider text not null default 'ikhokha',
  provider_transaction_id text,
  customer_name text,
  customer_email text,
  customer_phone text,
  metadata jsonb not null default '{}'::jsonb,
  paid_at timestamptz
);

create table public.izakhono_provisioning_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null,
  external_transaction_id text not null unique,
  offer_code text not null,
  status text not null default 'queued',
  current_step text not null default 'intake',
  manifest jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.provisioner_jobs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid,
  site_id uuid,
  customer_email text,
  domain text,
  package text,
  status text not null default 'queued',
  current_step text,
  progress integer not null default 0,
  idempotency_key text not null unique,
  error_code text,
  error_message text,
  intervention_required boolean not null default false,
  intervention_instructions text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  owner_id uuid
);

create table public.provisioner_steps (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.provisioner_jobs(id),
  step_key text not null,
  service_type text not null,
  provider text,
  status text not null default 'queued',
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  idempotency_key text not null,
  depends_on text[] not null default '{}',
  external_reference text,
  output jsonb not null default '{}'::jsonb,
  error_code text,
  error_message text,
  next_retry_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.provisioner_events (
  id bigint generated always as identity primary key,
  job_id uuid,
  step_id uuid,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  name text not null,
  slug text not null,
  industry text not null default 'general',
  theme text not null default 'bold',
  package text not null default 'start',
  status text not null default 'draft',
  brand_color text not null default '#0BB3BF',
  accent_color text not null default '#D4AF37',
  logo_url text,
  hero_image_url text,
  contact jsonb not null default '{}'::jsonb,
  content jsonb not null default '{}'::jsonb,
  generated_html text,
  published_url text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  brief jsonb not null default '{}'::jsonb,
  design_directions jsonb not null default '[]'::jsonb,
  selected_direction text,
  qa_report jsonb not null default '{}'::jsonb,
  generation_mode text not null default 'manual',
  generated_at timestamptz,
  verified_at timestamptz,
  quality_level text not null default 'draft',
  professional_gate jsonb not null default '{}'::jsonb,
  host_tenant_id uuid,
  host_site_id uuid,
  host_provisioner_job_id uuid,
  host_provisioning_status text default 'not_started'
);

-- Existing server-only persistent API rate bucket used by IZAKHONO ONE.
create table public.vf_api_rate (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  created_at timestamptz not null default now(),
  action text not null default 'unknown'
);
create index vf_api_rate_ip_time_idx on public.vf_api_rate(ip_hash, created_at desc);
create index vf_api_rate_action_idx on public.vf_api_rate(ip_hash, action, created_at desc);
create index vf_api_rate_action_created_idx on public.vf_api_rate(action, created_at);
alter table public.vf_api_rate enable row level security;
grant all on public.vf_api_rate to service_role;

-- Dependency shims only: these queue claim implementations are not under test here.
create or replace function public.provisioner_claim_next_job()
returns jsonb language sql security definer
set search_path = public
as $$ select null::jsonb $$;

create or replace function public.provisioner_claim_next_step(p_job_id uuid)
returns jsonb language sql security definer
set search_path = public
as $$ select null::jsonb $$;

-- Test-only replacement for the live site's AFTER INSERT host-enqueue trigger.
-- It creates deterministic database-owned linkage but performs no network operation.
create or replace function public.provisioner_test_attach_host_tenant()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_tenant_id uuid;
  v_job_id uuid;
begin
  insert into public.host_tenants(name, slug, status, owner_id)
  values (new.name, new.slug, 'active', new.owner_id)
  returning id into v_tenant_id;

  insert into public.provisioner_jobs(
    site_id, customer_email, package, status, current_step,
    idempotency_key, owner_id
  )
  values (
    new.id, new.contact->>'email', new.package, 'queued', 'tenant_prepare',
    'fixture-site-' || new.id::text, new.owner_id
  )
  returning id into v_job_id;

  update public.sites
     set host_tenant_id = v_tenant_id,
         host_site_id = new.id,
         host_provisioner_job_id = v_job_id,
         host_provisioning_status = 'queued'
   where id = new.id;
  return new;
end;
$$;

create trigger provisioner_test_attach_host_tenant
after insert on public.sites
for each row execute function public.provisioner_test_attach_host_tenant();

-- Reproduce unsafe starting grants so the PR migration must remove them.
grant select, insert, update, delete on public.izakhono_provisioning_jobs to anon, authenticated, service_role;
