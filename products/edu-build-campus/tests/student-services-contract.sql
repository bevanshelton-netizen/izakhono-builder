-- EDU-BUILD student services contract tests.
-- Run as a database administrator against a disposable database after migrations 001-003.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'edu_build_services_test') then
    create role edu_build_services_test nologin nosuperuser nocreatedb nocreaterole noinherit;
  end if;
end;
$$;
grant usage on schema edu_build to edu_build_services_test;
grant select, insert, update, delete on all tables in schema edu_build to edu_build_services_test;
grant usage, select on all sequences in schema edu_build to edu_build_services_test;

insert into edu_build.users (tenant_id, identity_subject, email, display_name, role, account_status)
values
 ('11111111-1111-4111-8111-111111111111','services-a','services-a@example.invalid','Services A','student','active'),
 ('22222222-2222-4222-8222-222222222222','services-b','services-b@example.invalid','Services B','administrator','active');

select id as user_a from edu_build.users
 where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='services-a' \gset

select set_config('app.user_id', :'user_a', false);
select id as programme_a from edu_build.programmes
 where tenant_id='11111111-1111-4111-8111-111111111111' limit 1 \gset
\if :{?programme_a}
\else
insert into edu_build.programmes (tenant_id, programme_code, title, offering_type, approval_state)
values ('11111111-1111-4111-8111-111111111111','SVC-001','Services Test Course','short_course','not_applicable')
returning id as programme_a \gset
\endif
insert into edu_build.applications
 (tenant_id, application_number, applicant_email, applicant_name, programme_id, intake_code)
values
 ('11111111-1111-4111-8111-111111111111','SVC-APP-001','learner@example.invalid','Services Learner', :'programme_a','2027-01')
returning id as application_a \gset
insert into edu_build.students (tenant_id, user_id, application_id, student_number)
values ('11111111-1111-4111-8111-111111111111', :'user_a', :'application_a','SVC-STU-001')
returning id as student_a \gset
insert into edu_build.enrolments (tenant_id, student_id, programme_id, intake_code, enrolment_status)
values ('11111111-1111-4111-8111-111111111111', :'student_a', :'programme_a','2027-01','active')
returning id as enrolment_a \gset

insert into edu_build.student_invoices
 (tenant_id, student_id, invoice_number, invoice_status, issued_at, created_by)
values
 ('11111111-1111-4111-8111-111111111111', :'student_a','SVC-INV-001','draft',null, :'user_a')
returning id as invoice_a \gset
insert into edu_build.student_invoice_lines
 (tenant_id, invoice_id, line_code, description, quantity, unit_amount_cents)
values ('11111111-1111-4111-8111-111111111111', :'invoice_a','TUITION','Test tuition',1,250000);
update edu_build.student_invoices set invoice_status='issued', issued_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and id=:'invoice_a';

insert into edu_build.student_invoices
 (tenant_id, student_id, invoice_number, invoice_status, created_by)
values ('11111111-1111-4111-8111-111111111111', :'student_a','SVC-INV-002','draft', :'user_a')
returning id as invoice_b \gset
insert into edu_build.student_invoice_lines
 (tenant_id, invoice_id, line_code, description, quantity, unit_amount_cents)
values ('11111111-1111-4111-8111-111111111111', :'invoice_b','TUITION','Second test tuition',1,50000);
update edu_build.student_invoices set invoice_status='issued', issued_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and id=:'invoice_b';

insert into edu_build.student_payment_attempts
 (tenant_id, student_id, invoice_id, provider, idempotency_key, request_hash,
  provider_reference, amount_cents, payment_status, settled_at)
values
 ('11111111-1111-4111-8111-111111111111', :'student_a', :'invoice_a','ikhokha',
  'svc-payment-0001', repeat('a',64),null,250000,'created',null)
returning id as payment_a \gset
update edu_build.student_payment_attempts
set payment_status='pending', provider_reference='ikhokha-test-ref-001', checkout_reference='https://securepay.ikhokha.red/test'
where tenant_id='11111111-1111-4111-8111-111111111111' and id=:'payment_a';
update edu_build.student_payment_attempts
set payment_status='succeeded', settled_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and id=:'payment_a';
insert into edu_build.student_payment_allocations
 (tenant_id, payment_attempt_id, invoice_id, amount_cents)
values ('11111111-1111-4111-8111-111111111111', :'payment_a', :'invoice_a',250000);

insert into edu_build.student_finance_events
 (tenant_id, actor_user_id, event_type, entity_type, entity_id, event_reference, event_data)
values
 ('11111111-1111-4111-8111-111111111111', :'user_a', 'payment.test.created', 'payment_attempt', :'payment_a', 'test-finance-event-001', '{"source":"contract-test"}'::jsonb);

insert into edu_build.student_support_cases
 (tenant_id, student_id, case_number, category, subject)
values ('11111111-1111-4111-8111-111111111111', :'student_a','SVC-CASE-001','academic','Learning access question')
returning id as case_a \gset
insert into edu_build.student_support_messages
 (tenant_id, case_id, author_user_id, message_body)
values ('11111111-1111-4111-8111-111111111111', :'case_a', :'user_a','Test support message');

insert into edu_build.workplace_partners
 (tenant_id, partner_code, legal_name, partner_status, agreement_reference,
  agreement_evidence_key, approved_by, approved_at)
values ('11111111-1111-4111-8111-111111111111','SVC-PARTNER-001',
 'Approved Test Partner','approved','AGREEMENT-001',
 'edu-build/11111111-1111-4111-8111-111111111111/agreements/001.pdf', :'user_a',now())
returning id as partner_a \gset
insert into edu_build.workplace_placements
 (tenant_id, student_id, enrolment_id, partner_id, placement_code,
  placement_status, approved_by, approved_at)
values ('11111111-1111-4111-8111-111111111111', :'student_a', :'enrolment_a',
 :'partner_a','SVC-PLACEMENT-001','approved', :'user_a',now())
returning id as placement_a \gset
insert into edu_build.workplace_logbook_entries
 (tenant_id, placement_id, student_id, entry_date, activity_summary,
  hours_claimed, entry_status, submitted_at)
values ('11111111-1111-4111-8111-111111111111', :'placement_a', :'student_a',
 current_date,'Observed supervised workplace activity',4,'submitted',now());

-- A student may attach exactly one scanned private evidence object to a submitted entry.
set role edu_build_services_test;
begin;
select set_config('app.tenant_id', '11111111-1111-4111-8111-111111111111', true);
select set_config('app.user_id', :'user_a', true);
update edu_build.workplace_logbook_entries
set evidence_object_key='edu-build/11111111-1111-4111-8111-111111111111/workplace/evidence-001',
    evidence_sha256=repeat('a',64), evidence_media_type='application/pdf',
    evidence_file_size_bytes=1024, evidence_uploaded_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and placement_id=:'placement_a';
commit;
reset role;

do $$
begin
  begin
    update edu_build.workplace_logbook_entries
      set evidence_object_key='edu-build/11111111-1111-4111-8111-111111111111/workplace/evidence-002'
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and placement_id=(select id from edu_build.workplace_placements where placement_code='SVC-PLACEMENT-001');
    raise exception 'second workplace evidence attachment unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'Submitted workplace evidence may only be reviewed by its assigned mentor.' then raise; end if;
  end;
end;
$$;
-- The payment engine must not accept a different payment provider.
do $$
begin
  begin
    insert into edu_build.student_payment_attempts
      (tenant_id, student_id, provider, idempotency_key, request_hash, amount_cents)
    values
      ('11111111-1111-4111-8111-111111111111',
       (select id from edu_build.students where student_number='SVC-STU-001'),
       'stripe','svc-payment-0002',repeat('b',64),10000);
    raise exception 'unsupported payment provider unexpectedly accepted';
  exception when check_violation then null;
  end;
end;
$$;

-- A logbook entry cannot be attached to another student's placement.
do $$
begin
  begin
    update edu_build.workplace_logbook_entries
      set student_id = gen_random_uuid()
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and placement_id=(select id from edu_build.workplace_placements where placement_code='SVC-PLACEMENT-001');
    raise exception 'cross-student logbook association unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'Submitted workplace evidence may only be reviewed by its assigned mentor.' then raise; end if;
  end;
end;
$$;

set role edu_build_services_test;
begin;
select set_config('app.tenant_id', '11111111-1111-4111-8111-111111111111', true);
do $$
declare n integer;
begin
  select count(*) into n from edu_build.student_invoices;
  if n <> 2 then raise exception 'tenant A invoice visibility expected 2, got %', n; end if;
  if exists (select 1 from edu_build.student_invoices where tenant_id='22222222-2222-4222-8222-222222222222') then
    raise exception 'tenant A can see tenant B finance records';
  end if;
  select count(*) into n from edu_build.student_support_messages;
  if n <> 1 then raise exception 'tenant A support visibility expected 1, got %', n; end if;
  select count(*) into n from edu_build.workplace_placements;
  if n <> 1 then raise exception 'tenant A placement visibility expected 1, got %', n; end if;
end;
$$;
do $$
begin
  begin
    update edu_build.student_finance_events
      set event_type='tampered'
      where tenant_id='11111111-1111-4111-8111-111111111111';
    raise exception 'finance event mutation unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'EDU-BUILD finance events are append-only' then raise; end if;
  end;
  begin
    update edu_build.student_invoice_lines
      set unit_amount_cents=1
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and line_code='TUITION' and invoice_id=(select id from edu_build.student_invoices where invoice_number='SVC-INV-001');
    raise exception 'issued invoice line mutation unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Issued invoice lines are immutable.' then raise; end if;
  end;
  begin
    update edu_build.student_payment_attempts
      set payment_status='failed'
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and idempotency_key='svc-payment-0001';
    raise exception 'invalid payment transition unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Payment attempt status transition is not permitted.' then raise; end if;
  end;
  begin
    update edu_build.student_invoices set invoice_status='paid'
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and invoice_number='SVC-INV-002';
    raise exception 'invoice marked paid without ledger settlement unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Paid invoice status requires a fully settled allocation ledger.' then raise; end if;
  end;
  begin
    update edu_build.student_support_messages
      set message_body='tampered'
      where tenant_id='11111111-1111-4111-8111-111111111111';
    raise exception 'support message mutation unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'EDU-BUILD support messages are append-only' then raise; end if;
  end;
end;
$$;
rollback;
reset role;
drop owned by edu_build_services_test;
drop role edu_build_services_test;
