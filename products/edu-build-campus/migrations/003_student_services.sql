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
returns trigger language plpgsql as $edu$
begin
  raise exception 'EDU-BUILD finance events are append-only';
end;
$edu$;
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
returns trigger language plpgsql as $edu$
begin
  raise exception 'EDU-BUILD support messages are append-only';
end;
$edu$;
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


create or replace function edu_build.validate_workplace_placement()
returns trigger language plpgsql as $edu$
declare enrolled_student uuid; partner_state text; mentor_role text; mentor_state text;
begin
  select student_id into enrolled_student
  from edu_build.enrolments
  where tenant_id = new.tenant_id and id = new.enrolment_id;
  if not found or enrolled_student <> new.student_id then
    raise exception 'Workplace placement enrolment must belong to the same student.';
  end if;
  select partner_status into partner_state
  from edu_build.workplace_partners
  where tenant_id = new.tenant_id and id = new.partner_id;
  if not found then raise exception 'Workplace partner was not found.'; end if;
  if new.placement_status in ('approved','active','completed') and partner_state <> 'approved' then
    raise exception 'Only an approved workplace partner may host an approved placement.';
  end if;
  if new.placement_status in ('active','completed') and new.mentor_user_id is null then
    raise exception 'Active workplace placements require an assigned mentor.';
  end if;
  if new.mentor_user_id is not null then
    select role, account_status into mentor_role, mentor_state
    from edu_build.users
    where tenant_id = new.tenant_id and id = new.mentor_user_id;
    if not found or mentor_role <> 'workplace_mentor' or mentor_state <> 'active' then
      raise exception 'Placement mentor must be an active workplace mentor account.';
    end if;
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_workplace_placement_guard on edu_build.workplace_placements;
create trigger edu_build_workplace_placement_guard
before insert or update of enrolment_id, student_id, partner_id, mentor_user_id, placement_status
on edu_build.workplace_placements
for each row execute function edu_build.validate_workplace_placement();

create table if not exists edu_build.workplace_logbook_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  placement_id uuid not null,
  student_id uuid not null,
  entry_date date not null,
  activity_summary text not null check (length(activity_summary) between 1 and 10000),
  hours_claimed numeric(6,2) not null check (hours_claimed > 0 and hours_claimed <= 24),
  evidence_object_key text,
  evidence_sha256 char(64),
  evidence_media_type text check (evidence_media_type is null or evidence_media_type in ('application/pdf','image/jpeg','image/png')),
  evidence_file_size_bytes integer check (evidence_file_size_bytes is null or evidence_file_size_bytes between 1 and 10485760),
  evidence_uploaded_at timestamptz,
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



alter table edu_build.workplace_logbook_entries
  add column if not exists evidence_sha256 char(64),
  add column if not exists evidence_media_type text,
  add column if not exists evidence_file_size_bytes integer,
  add column if not exists evidence_uploaded_at timestamptz;

do $edu$
begin
  if not exists (select 1 from pg_constraint where conname = 'workplace_evidence_media_type_check') then
    alter table edu_build.workplace_logbook_entries add constraint workplace_evidence_media_type_check
      check (evidence_media_type is null or evidence_media_type in ('application/pdf','image/jpeg','image/png'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'workplace_evidence_file_size_check') then
    alter table edu_build.workplace_logbook_entries add constraint workplace_evidence_file_size_check
      check (evidence_file_size_bytes is null or evidence_file_size_bytes between 1 and 10485760);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'workplace_evidence_metadata_complete_check') then
    alter table edu_build.workplace_logbook_entries add constraint workplace_evidence_metadata_complete_check
      check ((evidence_object_key is null and evidence_sha256 is null and evidence_media_type is null and evidence_file_size_bytes is null and evidence_uploaded_at is null)
        or (evidence_object_key is not null and evidence_sha256 is not null and evidence_sha256 ~ '^[0-9a-f]{64}));
  end if;
end;
$edu$;

create or replace function edu_build.validate_workplace_logbook_entry()
returns trigger language plpgsql as $edu$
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
$edu$;
drop trigger if exists edu_build_workplace_logbook_guard on edu_build.workplace_logbook_entries;
create trigger edu_build_workplace_logbook_guard
before insert or update of placement_id, student_id, entry_status
on edu_build.workplace_logbook_entries
for each row execute function edu_build.validate_workplace_logbook_entry();


create or replace function edu_build.guard_student_invoice_line_mutation()
returns trigger language plpgsql as $edu$
declare target_tenant uuid; target_invoice uuid; invoice_state text;
begin
  target_tenant := coalesce(new.tenant_id, old.tenant_id);
  target_invoice := coalesce(new.invoice_id, old.invoice_id);
  select invoice_status into invoice_state
  from edu_build.student_invoices
  where tenant_id = target_tenant and id = target_invoice
  for update;
  if not found then raise exception 'Invoice line must belong to an existing invoice.'; end if;
  if invoice_state <> 'draft' then
    raise exception 'Issued invoice lines are immutable.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_invoice_lines_guard on edu_build.student_invoice_lines;
create trigger edu_build_invoice_lines_guard
before insert or update or delete on edu_build.student_invoice_lines
for each row execute function edu_build.guard_student_invoice_line_mutation();

create or replace function edu_build.guard_student_invoice_status()
returns trigger language plpgsql as $edu$
declare invoice_total numeric; invoice_paid numeric;
begin
  if new.invoice_status = old.invoice_status then return new; end if;
  if not (
    (old.invoice_status = 'draft' and new.invoice_status in ('issued','void'))
    or (old.invoice_status = 'issued' and new.invoice_status in ('part_paid','paid','overdue','void'))
    or (old.invoice_status = 'part_paid' and new.invoice_status in ('paid','overdue','void'))
    or (old.invoice_status = 'overdue' and new.invoice_status in ('part_paid','paid','void'))
  ) then
    raise exception 'Invoice status transition is not permitted.';
  end if;
  select round(coalesce(sum(l.quantity * l.unit_amount_cents),0)),
         coalesce((select sum(a.amount_cents)
                   from edu_build.student_payment_allocations a
                   join edu_build.student_payment_attempts p
                     on p.tenant_id = a.tenant_id and p.id = a.payment_attempt_id
                   where a.tenant_id = new.tenant_id and a.invoice_id = new.id
                     and p.payment_status = 'succeeded'),0)
    into invoice_total, invoice_paid
  from edu_build.student_invoice_lines l
  where l.tenant_id = new.tenant_id and l.invoice_id = new.id;
  if new.invoice_status = 'issued' and invoice_total <= 0 then
    raise exception 'An invoice must contain a positive amount before issue.';
  end if;
  if new.invoice_status = 'part_paid' and not (invoice_paid > 0 and invoice_paid < invoice_total) then
    raise exception 'Part-paid invoice status must match its settled allocation ledger.';
  end if;
  if new.invoice_status = 'paid' and not (invoice_total > 0 and invoice_paid >= invoice_total) then
    raise exception 'Paid invoice status requires a fully settled allocation ledger.';
  end if;
  if new.invoice_status = 'overdue' and (new.due_at is null or new.due_at >= current_date or invoice_paid >= invoice_total) then
    raise exception 'Overdue invoice status requires an expired due date and an outstanding balance.';
  end if;
  if new.invoice_status = 'void' and invoice_paid > 0 then
    raise exception 'An invoice with settled payments cannot be voided.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_invoice_status_guard on edu_build.student_invoices;
create trigger edu_build_invoice_status_guard
before update of invoice_status on edu_build.student_invoices
for each row execute function edu_build.guard_student_invoice_status();

create or replace function edu_build.guard_student_payment_attempt_insert()
returns trigger language plpgsql as $edu$
begin
  if new.payment_status <> 'created' or new.settled_at is not null
     or new.provider_reference is not null or new.checkout_reference is not null then
    raise exception 'New payment attempts must begin in the created state without a provider link.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_payment_attempt_insert_guard on edu_build.student_payment_attempts;
create trigger edu_build_payment_attempt_insert_guard
before insert on edu_build.student_payment_attempts
for each row execute function edu_build.guard_student_payment_attempt_insert();

create or replace function edu_build.guard_student_payment_attempt_update()
returns trigger language plpgsql as $edu$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.student_id is distinct from old.student_id
     or new.invoice_id is distinct from old.invoice_id
     or new.provider is distinct from old.provider
     or new.idempotency_key is distinct from old.idempotency_key
     or new.external_transaction_id is distinct from old.external_transaction_id
     or new.request_hash is distinct from old.request_hash
     or new.amount_cents is distinct from old.amount_cents
     or new.currency is distinct from old.currency then
    raise exception 'Reserved payment attempt terms are immutable.';
  end if;
  if old.provider_reference is not null and new.provider_reference is distinct from old.provider_reference then
    raise exception 'Payment provider reference is immutable once assigned.';
  end if;
  if old.checkout_reference is not null and new.checkout_reference is distinct from old.checkout_reference then
    raise exception 'Payment checkout reference is immutable once assigned.';
  end if;
  if new.payment_status <> old.payment_status and not (
    (old.payment_status = 'created' and new.payment_status in ('pending','failed','cancelled'))
    or (old.payment_status = 'pending' and new.payment_status in ('succeeded','failed','cancelled'))
    or (old.payment_status = 'succeeded' and new.payment_status = 'reversed')
  ) then
    raise exception 'Payment attempt status transition is not permitted.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_payment_attempt_guard on edu_build.student_payment_attempts;
create trigger edu_build_payment_attempt_guard
before update on edu_build.student_payment_attempts
for each row execute function edu_build.guard_student_payment_attempt_update();


create or replace function edu_build.guard_workplace_logbook_actor()
returns trigger language plpgsql as $edu$
declare actor_id uuid; actor_role text; student_user_id uuid; mentor_user_id uuid;
begin
  actor_id := nullif(current_setting('app.user_id', true), '')::uuid;
  select s.user_id, p.mentor_user_id
    into student_user_id, mentor_user_id
  from edu_build.workplace_placements p
  join edu_build.students s on s.tenant_id = p.tenant_id and s.id = p.student_id
  where p.tenant_id = coalesce(new.tenant_id, old.tenant_id)
    and p.id = coalesce(new.placement_id, old.placement_id);
  select role into actor_role from edu_build.users
  where tenant_id = coalesce(new.tenant_id, old.tenant_id) and id = actor_id;

  if tg_op = 'INSERT' then
    if actor_id is null or actor_role <> 'student' or actor_id <> student_user_id
       or new.student_id is distinct from (select student_id from edu_build.workplace_placements where tenant_id = new.tenant_id and id = new.placement_id)
       or new.entry_status not in ('draft','submitted') then
      raise exception 'Only the student assigned to a placement may create a draft or submitted logbook entry.';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if actor_role = 'student' and actor_id = student_user_id
       and old.entry_status = 'draft' and new.entry_status in ('draft','submitted') then
      if new.verified_by is not null or new.verified_at is not null then
        raise exception 'Students cannot verify their own workplace evidence.';
      end if;
      return new;
    end if;
    if actor_role = 'student' and actor_id = student_user_id
       and old.entry_status = 'submitted' and new.entry_status = 'submitted'
       and old.evidence_object_key is null and new.evidence_object_key like ('edu-build/' || new.tenant_id::text || '/workplace/%')
       and new.student_id = old.student_id and new.placement_id = old.placement_id
       and new.entry_date = old.entry_date and new.activity_summary = old.activity_summary
       and new.hours_claimed = old.hours_claimed and new.submitted_at = old.submitted_at
       and new.verified_by is not distinct from old.verified_by
       and new.verified_at is not distinct from old.verified_at then
      return new;
    end if;
    if actor_role = 'workplace_mentor' and actor_id = mentor_user_id and old.entry_status = 'submitted'
       and new.entry_status in ('verified','returned')
       and new.student_id = old.student_id
       and new.placement_id = old.placement_id
       and new.entry_date = old.entry_date
       and new.activity_summary = old.activity_summary
       and new.hours_claimed = old.hours_claimed
       and new.evidence_object_key is not distinct from old.evidence_object_key
       and new.evidence_sha256 is not distinct from old.evidence_sha256
       and new.evidence_media_type is not distinct from old.evidence_media_type
       and new.evidence_file_size_bytes is not distinct from old.evidence_file_size_bytes
       and new.evidence_uploaded_at is not distinct from old.evidence_uploaded_at
       and new.verified_by = actor_id and new.verified_at is not null then
      return new;
    end if;
    raise exception 'Submitted workplace evidence may only be reviewed by its assigned mentor.';
  elsif tg_op = 'DELETE' then
    if actor_role = 'student' and actor_id = student_user_id and old.entry_status = 'draft' then return old; end if;
    raise exception 'Submitted workplace evidence cannot be deleted.';
  end if;
  return null;
end;
$edu$;
drop trigger if exists edu_build_workplace_logbook_actor_guard on edu_build.workplace_logbook_entries;
create trigger edu_build_workplace_logbook_actor_guard
before insert or update or delete on edu_build.workplace_logbook_entries
for each row execute function edu_build.guard_workplace_logbook_actor();

-- Tenant isolation applies to every student-service table. Fine-grained
-- student/staff ownership and assignment checks remain mandatory in API services.
do $edu$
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
$edu$;

commit;
 and evidence_media_type is not null and evidence_file_size_bytes is not null and evidence_file_size_bytes between 1 and 10485760 and evidence_uploaded_at is not null));
  end if;
end;
$edu$;

create or replace function edu_build.validate_workplace_logbook_entry()
returns trigger language plpgsql as $edu$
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
$edu$;
drop trigger if exists edu_build_workplace_logbook_guard on edu_build.workplace_logbook_entries;
create trigger edu_build_workplace_logbook_guard
before insert or update of placement_id, student_id, entry_status
on edu_build.workplace_logbook_entries
for each row execute function edu_build.validate_workplace_logbook_entry();


create or replace function edu_build.guard_student_invoice_line_mutation()
returns trigger language plpgsql as $edu$
declare target_tenant uuid; target_invoice uuid; invoice_state text;
begin
  target_tenant := coalesce(new.tenant_id, old.tenant_id);
  target_invoice := coalesce(new.invoice_id, old.invoice_id);
  select invoice_status into invoice_state
  from edu_build.student_invoices
  where tenant_id = target_tenant and id = target_invoice
  for update;
  if not found then raise exception 'Invoice line must belong to an existing invoice.'; end if;
  if invoice_state <> 'draft' then
    raise exception 'Issued invoice lines are immutable.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_invoice_lines_guard on edu_build.student_invoice_lines;
create trigger edu_build_invoice_lines_guard
before insert or update or delete on edu_build.student_invoice_lines
for each row execute function edu_build.guard_student_invoice_line_mutation();

create or replace function edu_build.guard_student_invoice_status()
returns trigger language plpgsql as $edu$
declare invoice_total numeric; invoice_paid numeric;
begin
  if new.invoice_status = old.invoice_status then return new; end if;
  if not (
    (old.invoice_status = 'draft' and new.invoice_status in ('issued','void'))
    or (old.invoice_status = 'issued' and new.invoice_status in ('part_paid','paid','overdue','void'))
    or (old.invoice_status = 'part_paid' and new.invoice_status in ('paid','overdue','void'))
    or (old.invoice_status = 'overdue' and new.invoice_status in ('part_paid','paid','void'))
  ) then
    raise exception 'Invoice status transition is not permitted.';
  end if;
  select round(coalesce(sum(l.quantity * l.unit_amount_cents),0)),
         coalesce((select sum(a.amount_cents)
                   from edu_build.student_payment_allocations a
                   join edu_build.student_payment_attempts p
                     on p.tenant_id = a.tenant_id and p.id = a.payment_attempt_id
                   where a.tenant_id = new.tenant_id and a.invoice_id = new.id
                     and p.payment_status = 'succeeded'),0)
    into invoice_total, invoice_paid
  from edu_build.student_invoice_lines l
  where l.tenant_id = new.tenant_id and l.invoice_id = new.id;
  if new.invoice_status = 'issued' and invoice_total <= 0 then
    raise exception 'An invoice must contain a positive amount before issue.';
  end if;
  if new.invoice_status = 'part_paid' and not (invoice_paid > 0 and invoice_paid < invoice_total) then
    raise exception 'Part-paid invoice status must match its settled allocation ledger.';
  end if;
  if new.invoice_status = 'paid' and not (invoice_total > 0 and invoice_paid >= invoice_total) then
    raise exception 'Paid invoice status requires a fully settled allocation ledger.';
  end if;
  if new.invoice_status = 'overdue' and (new.due_at is null or new.due_at >= current_date or invoice_paid >= invoice_total) then
    raise exception 'Overdue invoice status requires an expired due date and an outstanding balance.';
  end if;
  if new.invoice_status = 'void' and invoice_paid > 0 then
    raise exception 'An invoice with settled payments cannot be voided.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_invoice_status_guard on edu_build.student_invoices;
create trigger edu_build_invoice_status_guard
before update of invoice_status on edu_build.student_invoices
for each row execute function edu_build.guard_student_invoice_status();

create or replace function edu_build.guard_student_payment_attempt_insert()
returns trigger language plpgsql as $edu$
begin
  if new.payment_status <> 'created' or new.settled_at is not null
     or new.provider_reference is not null or new.checkout_reference is not null then
    raise exception 'New payment attempts must begin in the created state without a provider link.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_payment_attempt_insert_guard on edu_build.student_payment_attempts;
create trigger edu_build_payment_attempt_insert_guard
before insert on edu_build.student_payment_attempts
for each row execute function edu_build.guard_student_payment_attempt_insert();

create or replace function edu_build.guard_student_payment_attempt_update()
returns trigger language plpgsql as $edu$
begin
  if new.tenant_id is distinct from old.tenant_id
     or new.student_id is distinct from old.student_id
     or new.invoice_id is distinct from old.invoice_id
     or new.provider is distinct from old.provider
     or new.idempotency_key is distinct from old.idempotency_key
     or new.external_transaction_id is distinct from old.external_transaction_id
     or new.request_hash is distinct from old.request_hash
     or new.amount_cents is distinct from old.amount_cents
     or new.currency is distinct from old.currency then
    raise exception 'Reserved payment attempt terms are immutable.';
  end if;
  if old.provider_reference is not null and new.provider_reference is distinct from old.provider_reference then
    raise exception 'Payment provider reference is immutable once assigned.';
  end if;
  if old.checkout_reference is not null and new.checkout_reference is distinct from old.checkout_reference then
    raise exception 'Payment checkout reference is immutable once assigned.';
  end if;
  if new.payment_status <> old.payment_status and not (
    (old.payment_status = 'created' and new.payment_status in ('pending','failed','cancelled'))
    or (old.payment_status = 'pending' and new.payment_status in ('succeeded','failed','cancelled'))
    or (old.payment_status = 'succeeded' and new.payment_status = 'reversed')
  ) then
    raise exception 'Payment attempt status transition is not permitted.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_payment_attempt_guard on edu_build.student_payment_attempts;
create trigger edu_build_payment_attempt_guard
before update on edu_build.student_payment_attempts
for each row execute function edu_build.guard_student_payment_attempt_update();


create or replace function edu_build.guard_workplace_logbook_actor()
returns trigger language plpgsql as $edu$
declare actor_id uuid; actor_role text; student_user_id uuid; mentor_user_id uuid;
begin
  actor_id := nullif(current_setting('app.user_id', true), '')::uuid;
  select s.user_id, p.mentor_user_id
    into student_user_id, mentor_user_id
  from edu_build.workplace_placements p
  join edu_build.students s on s.tenant_id = p.tenant_id and s.id = p.student_id
  where p.tenant_id = coalesce(new.tenant_id, old.tenant_id)
    and p.id = coalesce(new.placement_id, old.placement_id);
  select role into actor_role from edu_build.users
  where tenant_id = coalesce(new.tenant_id, old.tenant_id) and id = actor_id;

  if tg_op = 'INSERT' then
    if actor_id is null or actor_role <> 'student' or actor_id <> student_user_id
       or new.student_id is distinct from (select student_id from edu_build.workplace_placements where tenant_id = new.tenant_id and id = new.placement_id)
       or new.entry_status not in ('draft','submitted') then
      raise exception 'Only the student assigned to a placement may create a draft or submitted logbook entry.';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if actor_role = 'student' and actor_id = student_user_id
       and old.entry_status = 'draft' and new.entry_status in ('draft','submitted') then
      if new.verified_by is not null or new.verified_at is not null then
        raise exception 'Students cannot verify their own workplace evidence.';
      end if;
      return new;
    end if;
    if actor_role = 'student' and actor_id = student_user_id
       and old.entry_status = 'submitted' and new.entry_status = 'submitted'
       and old.evidence_object_key is null and new.evidence_object_key like ('edu-build/' || new.tenant_id::text || '/workplace/%')
       and new.student_id = old.student_id and new.placement_id = old.placement_id
       and new.entry_date = old.entry_date and new.activity_summary = old.activity_summary
       and new.hours_claimed = old.hours_claimed and new.submitted_at = old.submitted_at
       and new.verified_by is not distinct from old.verified_by
       and new.verified_at is not distinct from old.verified_at then
      return new;
    end if;
    if actor_role = 'workplace_mentor' and actor_id = mentor_user_id and old.entry_status = 'submitted'
       and new.entry_status in ('verified','returned')
       and new.student_id = old.student_id
       and new.placement_id = old.placement_id
       and new.entry_date = old.entry_date
       and new.activity_summary = old.activity_summary
       and new.hours_claimed = old.hours_claimed
       and new.evidence_object_key is not distinct from old.evidence_object_key
       and new.evidence_sha256 is not distinct from old.evidence_sha256
       and new.evidence_media_type is not distinct from old.evidence_media_type
       and new.evidence_file_size_bytes is not distinct from old.evidence_file_size_bytes
       and new.evidence_uploaded_at is not distinct from old.evidence_uploaded_at
       and new.verified_by = actor_id and new.verified_at is not null then
      return new;
    end if;
    raise exception 'Submitted workplace evidence may only be reviewed by its assigned mentor.';
  elsif tg_op = 'DELETE' then
    if actor_role = 'student' and actor_id = student_user_id and old.entry_status = 'draft' then return old; end if;
    raise exception 'Submitted workplace evidence cannot be deleted.';
  end if;
  return null;
end;
$edu$;
drop trigger if exists edu_build_workplace_logbook_actor_guard on edu_build.workplace_logbook_entries;
create trigger edu_build_workplace_logbook_actor_guard
before insert or update or delete on edu_build.workplace_logbook_entries
for each row execute function edu_build.guard_workplace_logbook_actor();

-- Tenant isolation applies to every student-service table. Fine-grained
-- student/staff ownership and assignment checks remain mandatory in API services.
do $edu$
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
$edu$;

commit;
