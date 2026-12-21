-- CONNECTA: serialize rate-limit consumption so concurrent requests cannot race the counter.
-- The Edge Function calls this with the service-role client only.

create or replace function public.connecta_rate_limit_consume(
  p_bucket_key text,
  p_limit integer,
  p_window_seconds integer,
  p_retention_seconds integer default 86400
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_count bigint;
begin
  if p_bucket_key is null or length(p_bucket_key) < 1 or length(p_bucket_key) > 128 then
    raise exception 'invalid rate-limit bucket';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100000 then
    raise exception 'invalid rate-limit limit';
  end if;
  if p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 2592000 then
    raise exception 'invalid rate-limit window';
  end if;
  if p_retention_seconds is null or p_retention_seconds < p_window_seconds or p_retention_seconds > 2592000 then
    raise exception 'invalid rate-limit retention';
  end if;

  -- Transaction-scoped lock makes count + insert one serialized operation per bucket.
  perform pg_advisory_xact_lock(hashtextextended(p_bucket_key, 0));

  delete from public.connecta_rate_events
  where created_at < v_now - make_interval(secs => p_retention_seconds);

  select count(*)
    into v_count
  from public.connecta_rate_events
  where bucket_key = p_bucket_key
    and created_at >= v_now - make_interval(secs => p_window_seconds);

  if v_count >= p_limit then
    return false;
  end if;

  insert into public.connecta_rate_events (bucket_key) values (p_bucket_key);
  return true;
end;
$function$;

revoke all on function public.connecta_rate_limit_consume(text, integer, integer, integer) from public;
revoke all on function public.connecta_rate_limit_consume(text, integer, integer, integer) from anon, authenticated;
grant execute on function public.connecta_rate_limit_consume(text, integer, integer, integer) to service_role;
