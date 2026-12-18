begin;

select plan(17);

select has_table('public', 'izakhono_cash_orders',
  'cash checkout source table exists');
select has_table('public', 'izakhono_provisioning_jobs',
  'paid cash-order provisioning queue exists');
select has_table('public', 'provisioner_jobs',
  'general hosting Provisioner queue exists');
select has_table('public', 'provisioner_steps',
  'general hosting Provisioner steps exist');

select has_function(
  'public', 'claim_paid_website_order',
  array['text','text','text','text','text','text'],
  'authenticated paid website claim RPC exists'
);

select ok(
  has_function_privilege('authenticated',
    'public.claim_paid_website_order(text,text,text,text,text,text)', 'EXECUTE'),
  'authenticated customers can execute the paid website claim RPC'
);
select ok(
  not has_function_privilege('anon',
    'public.claim_paid_website_order(text,text,text,text,text,text)', 'EXECUTE'),
  'anonymous users cannot execute the paid website claim RPC'
);
select ok(
  not has_function_privilege('service_role',
    'public.claim_paid_website_order(text,text,text,text,text,text)', 'EXECUTE'),
  'service role cannot execute the customer-facing paid claim RPC'
);

select ok(
  has_function_privilege('service_role',
    'public.provisioner_run_once(integer)', 'EXECUTE'),
  'trusted worker can execute the general Provisioner runner'
);
select ok(
  not has_function_privilege('authenticated',
    'public.provisioner_run_once(integer)', 'EXECUTE'),
  'authenticated customers cannot execute the general Provisioner runner'
);
select ok(
  not has_function_privilege('anon',
    'public.provisioner_run_once(integer)', 'EXECUTE'),
  'anonymous users cannot execute the general Provisioner runner'
);

select ok(
  not has_table_privilege('anon',
    'public.izakhono_provisioning_jobs', 'SELECT'),
  'anonymous users cannot read the paid provisioning queue'
);
select ok(
  not has_table_privilege('authenticated',
    'public.izakhono_provisioning_jobs', 'SELECT'),
  'authenticated customers cannot read the paid provisioning queue'
);

-- Synthetic isolated fixture: no real payment, customer, or external provider call.
insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at,
                       raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001','authenticated','authenticated',
   'claim-owner@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now()),
  ('10000000-0000-4000-8000-000000000002','authenticated','authenticated',
   'other-user@example.invalid','',now(),'{}'::jsonb,'{}'::jsonb,now(),now())
on conflict (id) do nothing;

insert into public.izakhono_cash_orders(
  id, external_transaction_id, product_code, amount_cents, currency, status,
  payment_provider, provider_transaction_id, customer_email, metadata, paid_at
) values (
  '20000000-0000-4000-8000-000000000001',
  'CLAIM-TEST-00000001','digital-meishi',49900,'ZAR','paid',
  'ikhokha','IKHOKHA-TEST-0001','claim-owner@example.invalid',
  '{"provisioning":{"payment_verified":"true","state":"queued","offer":"digital-meishi","external_transaction_id":"CLAIM-TEST-00000001"}}'::jsonb,
  now()
);

insert into public.izakhono_provisioning_jobs(
  order_id, external_transaction_id, offer_code, status, manifest
) values (
  '20000000-0000-4000-8000-000000000001',
  'CLAIM-TEST-00000001','digital-meishi','queued',
  '{"payment_verified":"true","state":"queued","offer":"digital-meishi"}'::jsonb
);

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);

select is(
  public.claim_paid_website_order(
    'CLAIM-TEST-00000001','Fixture Business','fixture-business','general','bold',null
  )->>'idempotent',
  'false',
  'first authenticated claim creates an owner-bound site and host tenant'
);

select is(
  public.claim_paid_website_order(
    'CLAIM-TEST-00000001','Fixture Business','fixture-business','general','bold',null
  )->>'idempotent',
  'true',
  'same authenticated owner can safely replay the claim'
);

select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);

select throws_ok(
  $$ select public.claim_paid_website_order(
       'CLAIM-TEST-00000001','Fixture Business','fixture-business','general','bold',null
     ) $$,
  'P0001',
  'ORDER_NOT_ELIGIBLE_FOR_CLAIM',
  'a different authenticated email cannot claim the paid order'
);

select * from finish();
rollback;
