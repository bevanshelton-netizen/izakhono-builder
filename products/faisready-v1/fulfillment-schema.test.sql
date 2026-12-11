\set ON_ERROR_STOP on

insert into iz_payment_intents (
  id, external_transaction_id, amount_minor, currency, status, provider,
  provider_payment_id, created_at, updated_at
) values (
  'pay_faisready_schema_test', 'FR-SCHEMA-TEST-001', 29900, 'ZAR',
  'paid', 'ikhokha', 'IK-SCHEMA-TEST-001', now(), now()
);

do $$
declare
  v_created integer;
  v_active integer;
  v_revoked integer;
  v_attempts integer;
begin
  select count(*) into v_created
    from faisready_create_pending_entitlement(
      'ent_faisready_schema_test',
      'FR-SCHEMA-TEST-001',
      'schema-test@example.invalid',
      'RE5',
      'RE5 Complete Preparation',
      repeat('a', 64),
      now() + interval '15 minutes'
    );
  if v_created <> 1 then raise exception 'Expected one new entitlement'; end if;

  select count(*) into v_created
    from faisready_create_pending_entitlement(
      'ent_duplicate_should_not_exist',
      'FR-SCHEMA-TEST-001',
      'schema-test@example.invalid',
      'RE5',
      'RE5 Complete Preparation',
      repeat('b', 64),
      now() + interval '15 minutes'
    );
  if v_created <> 0 then raise exception 'Duplicate payment created a second entitlement'; end if;

  perform id from faisready_set_notification_state(
    'ent_faisready_schema_test', 'sent', 'mail-ci-accepted', now()
  );

  perform * from faisready_activate_entitlement(
    'schema-test@example.invalid', repeat('c', 64), repeat('d', 64), 'core-user-schema-test', now()
  );

  select activation_attempts into v_attempts
    from faisready_learner_entitlements
   where payment_reference = 'FR-SCHEMA-TEST-001';
  if v_attempts <> 1 then raise exception 'Invalid activation attempt was not counted'; end if;

  select count(*) into v_active
    from faisready_activate_entitlement(
      'schema-test@example.invalid', repeat('a', 64), repeat('d', 64), 'core-user-schema-test', now()
    );
  if v_active <> 1 then raise exception 'Valid activation did not activate exactly one entitlement'; end if;

  if not faisready_has_active_entitlement('core-user-schema-test', 'RE5') then
    raise exception 'Active entitlement was not bound to the authenticated learner';
  end if;
  if faisready_has_active_entitlement('another-core-user', 'RE5') then
    raise exception 'A different learner can access the course';
  end if;

  select count(*) into v_active
    from faisready_activate_entitlement(
      'schema-test@example.invalid', repeat('a', 64), repeat('e', 64), 'core-user-schema-test', now()
    );
  if v_active <> 0 then raise exception 'Activation code was reusable'; end if;

  v_revoked := faisready_revoke_entitlement('FR-SCHEMA-TEST-001', 'test_refund', now());
  if v_revoked <> 1 then raise exception 'Refund did not revoke the entitlement'; end if;

  if exists (
    select 1 from faisready_learner_entitlements
     where payment_reference = 'FR-SCHEMA-TEST-001' and status <> 'revoked'
  ) then raise exception 'Revoked entitlement remains active'; end if;

  if faisready_has_active_entitlement('core-user-schema-test', 'RE5') then
    raise exception 'Refunded learner entitlement still grants access';
  end if;
end $$;

insert into iz_payment_intents (
  id, external_transaction_id, amount_minor, currency, status, provider,
  provider_payment_id, created_at, updated_at
) values (
  'pay_faisready_recovery_test', 'FR-SCHEMA-RECOVERY-001', 29900, 'ZAR',
  'paid', 'ikhokha', 'IK-SCHEMA-RECOVERY-001', now(), now()
);

do $$
declare
  v_count integer;
  v_open_count integer;
  v_row faisready_learner_entitlements%rowtype;
  v_exception_id bigint;
begin
  perform * from faisready_create_pending_entitlement(
    'ent_faisready_recovery_test', 'FR-SCHEMA-RECOVERY-001',
    'recovery-test@example.invalid', 'RE5', 'RE5 Complete Preparation',
    repeat('1',64), now() + interval '15 minutes'
  );
  perform id from faisready_set_notification_state(
    'ent_faisready_recovery_test', 'failed', null, now()
  );
  v_exception_id := faisready_enqueue_owner_exception(
    'ent_faisready_recovery_test', 'FR-SCHEMA-RECOVERY-001',
    'learner_access_email_failed', '{"errorClass":"TestMailError"}'::jsonb, now()
  );
  if v_exception_id is null then raise exception 'Owner exception was not queued'; end if;

  select count(*) into v_open_count
    from faisready_list_open_owner_exceptions(50)
   where entitlement_id = 'ent_faisready_recovery_test'
     and exception_type = 'learner_access_email_failed';
  if v_open_count <> 1 then raise exception 'Owner exception queue did not return the open exception'; end if;

  select * into v_row from faisready_rotate_failed_activation_code(
    'ent_faisready_recovery_test', repeat('2',64), now() + interval '15 minutes', now()
  );
  if not found then raise exception 'Failed notification was not eligible for recovery'; end if;
  if v_row.recovery_version <> 1 or v_row.notification_status <> 'pending' then
    raise exception 'Recovery did not rotate code and reset notification state';
  end if;

  perform id from faisready_set_notification_state(
    'ent_faisready_recovery_test', 'sent', 'mail-recovery-ci', now()
  );
  v_count := faisready_resolve_owner_exception('ent_faisready_recovery_test', now());
  if v_count <> 1 then raise exception 'Owner exception was not resolved'; end if;

  select * into v_row from faisready_learner_entitlements
   where id = 'ent_faisready_recovery_test';
  if v_row.notification_status <> 'sent' then raise exception 'Recovery notification not marked sent'; end if;
  if exists (select 1 from faisready_owner_exceptions where id = v_exception_id and status <> 'resolved') then
    raise exception 'Owner exception remains open after recovery';
  end if;
end $$;
