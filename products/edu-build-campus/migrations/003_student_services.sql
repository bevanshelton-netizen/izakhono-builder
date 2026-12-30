-- EDU-BUILD student finance, student support and workplace learning.
-- Draft migration: apply only through the controlled IZAKHONO migration runner,
-- after 001_core.sql and 002_learning_classroom.sql.

begin;

create table if not exists edu_build.student_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  invoice_number text not null,
  currency char(3) not null default 'ZAR' check (currency = 'ZAR'),
  invoice_status text not null default 'draft'
    check (invoice_status in ('draft','issued','part_paid','paid','overdue','void')),
  issued_at timestamptz,
  due_at date,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, invoice_number),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references edu_build.students (tenant_id, id),
  foreign key (tenant_id, created_by) references edu_build.users (tenant_id, id),
  check (invoice_status = 'draft' or issued_at is not null)
);

create table if not exists edu_build.student_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  invoice_id uuid not null,
  line_code text not null,
  description text not null,
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit_amount_cents bigint not null check (unit_amount_cents >= 0),
  created_at timestamptz not null default now(),
  unique (tenant_id, invoice_id, line_code),
  unique (tenant_id, id),
  foreign key (tenant_id, invoice_id)
    references edu_build.student_invoices (tenant_id, id) on delete restrict
);

create table if not exists edu_build.student_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  invoice_id uuid,
  provider text not null default 'ikhokha' check (provider = 'ikhokha'),
  idempotency_key text not null,
  external_transaction_id text not null default ('EDU-' || gen_random_uuid()::text),
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  provider_reference text,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null default 'ZAR' check (currency = 'ZAR'),
  payment_status text not null default 'created'
    check (payment_status in ('created','pending','succeeded','failed','cancelled','reversed')),
  checkout_reference text,
  webhook_event_reference text,
  initiated_at timestamptz not null default now(),
  settled_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  unique (tenant_id, external_transaction_id),
  unique (tenant_id, id),
  unique (tenant_id, provider, provider_reference),
  unique (tenant_id, provider, webhook_event_reference),
  foreign key (tenant_id, student_id) references edu_build.students (tenant_id, id),
  foreign key (tenant_id, invoice_id) references edu_build.student_invoices (tenant_id, id),
  check ((payment_status in ('succeeded','reversed') and settled_at is not null)
      or payment_status not in ('succeeded','reversed'))
);

create table if not exists edu_build.student_payment_allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  payment_attempt_id uuid not null,
  invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0),
  allocated_at timestamptz not null default now(),
  unique (tenant_id, payment_attempt_id, invoice_id),
  unique (tenant_id, id),
  foreign key (tenant_id, payment_attempt_id)
    references edu_build.student_payment_attempts (tenant_id, id),
  foreign key (tenant_id, invoice_id)
    references edu_build.student_invoices (tenant_id, id)
);

create table if not exists edu_build.student_finance_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  actor_user_id uuid,
  event_type text not null,
  entity_type text not null,
  entity_id text not null,
  event_reference text,
  occurred_at timestamptz not null default now(),
  event_data jsonb not null default '{}'::jsonb,
  foreign key (tenant_id, actor_user_id) references edu_build.users (tenant_id, id),
  unique (tenant_id, event_reference)
);

create or replace function edu_build.reject_finance_event_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'EDU-BUILD finance events are append-only';
end;
$$;
drop trigger if exists edu_build_finance_events_immutable on edu_build.student_finance_events;
create trigger edu_build_finance_events_immutable
before update or delete on edu_build.student_finance_events
for each row execute function edu_build.reject_finance_event_mutation();

create table if not exists edu_build.student_support_cases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  case_number text not null,
  category text not null check (category in (
    'academic','administrative','technical','finance','accessibility','other'
  )),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  case_status text not null default 'open'
    check (case_status in ('open','assigned','waiting_for_student','waiting_internal','resolved','closed')),
  subject text not null,
  assigned_to uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (tenant_id, case_number),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references edu_build.students (tenant_id, id),
  foreign key (tenant_id, assigned_to) references edu_build.users (tenant_id, id)
);

create table if not exists edu_build.student_support_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  case_id uuid not null,
  author_user_id uuid not null,
  message_body text not null check (length(message_body) between 1 and 20000),
  visibility text not null default 'student_and_staff'
    check (visibility in ('student_and_staff','staff_only')),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, case_id)
    references edu_build.student_support_cases (tenant_id, id) on delete restrict,
  foreign key (tenant_id, author_user_id)
    references edu_build.users (tenant_id, id)
);

create or replace function edu_build.reject_support_message_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'EDU-BUILD support messages are append-only';
end;
$$;
drop trigger if exists edu_build_support_messages_immutable on edu_build.student_support_messages;
create trigger edu_build_support_messages_immutable
before update or delete on edu_build.student_support_messages
for each row execute function edu_build.reject_support_message_mutation();

create table if not exists edu_build.workplace_partners (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  partner_code text not null,
  legal_name text not null,
  industry text,
  partner_status text not null default 'prospective'
    check (partner_status in ('prospective','due_diligence','approved','suspended','inactive')),
  agreement_reference text,
  agreement_evidence_key text,
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, partner_code),
  unique (tenant_id, id),
  foreign key (tenant_id, approved_by) references edu_build.users (tenant_id, id),
  check (
    partner_status <> 'approved'
    or (agreement_reference is not null and agreement_evidence_key is not null
        and approved_by is not null and approved_at is not null)
  ),
  check (
    agreement_evidence_key is null
    or agreement_evidence_key like ('edu-build/' || tenant_id::text || '/%')
  )
);

create table if not exists edu_build.workplace_placements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  enrolment_id uuid not null,
  partner_id uuid not null,
  mentor_user_id uuid,
  placement_code text not null,
  placement_status text not null default 'proposed'
    check (placement_status in ('proposed','approved','active','paused','completed','cancelled')),
  workplace_site_label text,
  starts_on date,
  ends_on date,
  required_hours numeric(8,2) check (required_hours is null or required_hours > 0),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, placement_code),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id) references edu_build.students (tenant_id, id),
  foreign key (tenant_id, enrolment_id) references edu_build.enrolments (tenant_id, id),
  foreign key (tenant_id, partner_id) references edu_build.workplace_partners (tenant_id, id),
  foreign key (tenant_id, mentor_user_id) references edu_build.users (tenant_id, id),
  foreign key (tenant_id, approved_by) references edu_build.users (tenant_id, id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (placement_status not in ('approved','active','completed')
      or (approved_by is not null and approved_at is not null))
);

create table if not exists edu_build.workplace_logbook_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  placement_id uuid not null,
  student_id uuid not null,
  entry_date date not null,
  activity_summary text not null check (length(activity_summary) between 1 and 10000),
  hours_claimed numeric(6,2) not null check (hours_claimed > 0 and hours_claimed <= 24),
  evidence_object_key text,
  entry_status text not null default 'submitted'
    check (entry_status in ('draft','submitted','verified','returned')),
  submitted_at timestamptz,
  verified_by uuid,
  verified_at timestamptz,
  mentor_comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, placement_id) references edu_build.workplace_placements (tenant_id, id),
  foreign key (tenant_id, student_id) references edu_build.students (tenant_id, id),
  foreign key (tenant_id, verified_by) references edu_build.users (tenant_id, id),
  check (entry_status not in ('submitted','verified','returned') or submitted_at is not null),
  check (entry_status <> 'verified' or (verified_by is not null and verified_at is not null)),
  check (evidence_object_key is null or evidence_object_key like ('edu-build/' || tenant_id::text || '/%'))
);

create or replace function edu_build.validate_workplace_logbook_entry()
returns trigger language plpgsql as $$
declare placement_student uuid; placement_status_value text;
begin
  select student_id, placement_status into placement_student, placement_status_value
  from edu_build.workplace_placements
  where tenant_id = new.tenant_id and id = new.placement_id;
  if not found or placement_student <> new.student_id
     or placement_status_value not in ('approved','active','completed') then
    raise exception 'Logbook entry must belong to the student on an approved workplace placement.';
  end if;
  return new;
end;
$$;
drop trigger if exists edu_build_workplace_logbook_guard on edu_build.workplace_logbook_entries;
create trigger edu_build_workplace_logbook_guard
before insert or update of placement_id, student_id, entry_status
on edu_build.workplace_logbook_entries
for each row execute function edu_build.validate_workplace_logbook_entry();

-- Tenant isolation applies to every student-service table. Fine-grained
-- student/staff ownership and assignment checks remain mandatory in API services.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'student_invoices','student_invoice_lines','student_payment_attempts',
    'student_payment_allocations','student_finance_events',
    'student_support_cases','student_support_messages',
    'workplace_partners','workplace_placements','workplace_logbook_entries'
  ]
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format('drop policy if exists tenant_isolation on edu_build.%I', table_name);
    execute format(
      'create policy tenant_isolation on edu_build.%I
       using (tenant_id = edu_build.current_tenant_id())
       with check (tenant_id = edu_build.current_tenant_id())',
      table_name
    );
  end loop;
end;
$$;

commit;
