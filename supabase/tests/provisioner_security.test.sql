begin;

select plan(13);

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

select * from finish();
rollback;
