BEGIN;

SELECT plan(8);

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
SELECT is(
  public.vf_consume_api_rate_limit(repeat('a', 64), 'owner_session', 2, 900),
  true,
  'first owner-session request is allowed'
);
SELECT is(
  public.vf_consume_api_rate_limit(repeat('a', 64), 'owner_session', 2, 900),
  true,
  'second owner-session request is allowed'
);
SELECT is(
  public.vf_consume_api_rate_limit(repeat('a', 64), 'owner_session', 2, 900),
  false,
  'third owner-session request is blocked'
);

INSERT INTO public.vf_api_rate(ip_hash, action, created_at)
VALUES (repeat('b', 64), 'owner_session', now() - interval '2 days');
SELECT is(
  public.vf_consume_api_rate_limit(repeat('b', 64), 'owner_session', 1, 900),
  true,
  'expired bucket records do not block a new request'
);

SELECT * FROM finish();
ROLLBACK;
