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

  update faisready_learner_entitlements
     set notification_status = 'sent', notification_sent_at = now()
   where payment_reference = 'FR-SCHEMA-TEST-001';

  perform * from faisready_activate_entitlement(
    'schema-test@example.invalid', repeat('c', 64), repeat('d', 64), now()
  );

  select activation_attempts into v_attempts
    from faisready_learner_entitlements
   where payment_reference = 'FR-SCHEMA-TEST-001';
  if v_attempts <> 1 then raise exception 'Invalid activation attempt was not counted'; end if;

  select count(*) into v_active
    from faisready_activate_entitlement(
      'schema-test@example.invalid', repeat('a', 64), repeat('d', 64), now()
    );
  if v_active <> 1 then raise exception 'Valid activation did not activate exactly one entitlement'; end if;

  select count(*) into v_active
    from faisready_activate_entitlement(
      'schema-test@example.invalid', repeat('a', 64), repeat('e', 64), now()
    );
  if v_active <> 0 then raise exception 'Activation code was reusable'; end if;

  v_revoked := faisready_revoke_entitlement('FR-SCHEMA-TEST-001', 'test_refund', now());
  if v_revoked <> 1 then raise exception 'Refund did not revoke the entitlement'; end if;

  if exists (
    select 1 from faisready_learner_entitlements
     where payment_reference = 'FR-SCHEMA-TEST-001' and status <> 'revoked'
  ) then raise exception 'Revoked entitlement remains active'; end if;
end $$;
