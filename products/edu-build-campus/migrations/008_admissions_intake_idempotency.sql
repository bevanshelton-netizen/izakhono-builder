-- EDU-BUILD public admissions intake idempotency and institutional decision ledger.
-- Public intake is rate-limited by the IZAKHONO EDGE adapter and is tenant-bound
-- by the runtime. This migration stores only hashes of caller idempotency keys.

begin;

create table if not exists edu_build.application_number_sequences (
  tenant_id uuid not null,
  sequence_year integer not null check (sequence_year between 2020 and 2200),
  last_issued bigint not null default 0 check (last_issued >= 0),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, sequence_year)
);

create table if not exists edu_build.application_intake_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  idempotency_key_sha256 char(64) not null check (idempotency_key_sha256 ~ '^[a-f0-9]{64}$'),
  request_sha256 char(64) not null check (request_sha256 ~ '^[a-f0-9]{64}$'),
  application_id uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  constraint application_intake_idempotency_uq unique (tenant_id, idempotency_key_sha256),
  foreign key (tenant_id, application_id)
    references edu_build.applications (tenant_id, id) on delete restrict
);

create table if not exists edu_build.application_decision_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  idempotency_key_sha256 char(64) not null check (idempotency_key_sha256 ~ '^[a-f0-9]{64}$'),
  request_sha256 char(64) not null check (request_sha256 ~ '^[a-f0-9]{64}$'),
  application_id uuid not null,
  decision_by uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  constraint application_decision_idempotency_uq unique (tenant_id, idempotency_key_sha256),
  foreign key (tenant_id, application_id)
    references edu_build.applications (tenant_id, id) on delete restrict,
  foreign key (tenant_id, decision_by)
    references edu_build.users (tenant_id, id)
);

do $edu$
declare table_name text;
begin
  foreach table_name in array array[
    'application_number_sequences',
    'application_intake_requests',
    'application_decision_requests'
  ]
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format('drop policy if exists tenant_isolation on edu_build.%I', table_name);
    execute format(
      'create policy tenant_isolation on edu_build.%I using (tenant_id = edu_build.current_tenant_id()) with check (tenant_id = edu_build.current_tenant_id())',
      table_name
    );
  end loop;
end;
$edu$;

commit;
