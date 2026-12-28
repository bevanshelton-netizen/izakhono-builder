BEGIN;

SELECT plan(17);

SELECT has_table('public', 'vf_api_rate', 'existing server-side rate bucket table is present');
SELECT has_function(
  'public',
  'vf_consume_api_rate_limit',
  ARRAY['text', 'text', 'integer', 'integer'],
  'persistent atomic rate-limit function exists'
);
SELECT ok(
  has_function_privilege('service_role', 'public.vf_consume_api_rate_limit(text,text,integer,integer)', 'EXECUTE'),
  'service_role can consume rate buckets'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.vf_consume_api_rate_limit(text,text,integer,integer)', 'EXECUTE'),
  'anon cannot consume or inspect rate buckets'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.vf_consume_api_rate_limit(text,text,integer,integer)', 'EXECUTE'),
  'authenticated users cannot consume or inspect rate buckets'
);
SELECT ok(
  NOT has_table_privilege('anon', 'public.vf_api_rate', 'SELECT'),
  'anon cannot read rate bucket rows'
);
SELECT ok(
  NOT has_table_privilege('authenticated', 'public.vf_api_rate', 'SELECT'),
  'authenticated users cannot read rate bucket rows'
);
SELECT has_function(
  'public',
  'vf_prune_api_rate_limits',
  ARRAY[]::text[],
  'separate maintenance cleanup function exists'
);
SELECT ok(
  has_function_privilege('service_role', 'public.vf_prune_api_rate_limits()', 'EXECUTE'),
  'service_role can run scheduled bucket cleanup'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.vf_prune_api_rate_limits()', 'EXECUTE'),
  'anon cannot trigger bucket cleanup'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.vf_prune_api_rate_limits()', 'EXECUTE'),
  'authenticated users cannot trigger bucket cleanup'
);
SELECT is(
  public.vf_consume_api_rate_limit(repeat('a', 64), 'one_owner_session', 2, 900),
  true,
  'first owner-session request is allowed'
);
SELECT is(
  public.vf_consume_api_rate_limit(repeat('a', 64), 'one_owner_session', 2, 900),
  true,
  'second owner-session request is allowed'
);
SELECT is(
  public.vf_consume_api_rate_limit(repeat('a', 64), 'one_owner_session', 2, 900),
  false,
  'third owner-session request is blocked'
);

INSERT INTO public.vf_api_rate(ip_hash, action, created_at)
VALUES (repeat('b', 64), 'one_owner_session', now() - interval '2 days');
SELECT is(
  public.vf_consume_api_rate_limit(repeat('c', 64), 'one_owner_session', 1, 900),
  true,
  'expired records do not block a different active owner bucket'
);
SELECT is(
  public.vf_prune_api_rate_limits(),
  1,
  'separate maintenance function prunes the expired ONE API bucket'
);
SELECT is(
  (SELECT count(*)::integer FROM public.vf_api_rate
    WHERE ip_hash = repeat('b', 64) AND action = 'one_owner_session'),
  0,
  'expired bucket is removed by maintenance cleanup'
);

SELECT * FROM finish();
ROLLBACK;
