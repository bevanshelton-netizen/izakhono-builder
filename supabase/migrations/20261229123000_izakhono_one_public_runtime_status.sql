create or replace function public.iz_one_public_runtime_status()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, one, pg_temp
as $function$
  select jsonb_build_object(
    'ok', true,
    'source', 'supabase',
    'read_only', true,
    'runtime',
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'service_slug', r.service_slug,
          'state', r.state,
          'health', r.health,
          'version', r.version,
          'last_check_at', r.last_check_at
        )
        order by r.service_slug
      ),
      '[]'::jsonb
    )
  )
  from one.service_runtime_state as r
  where r.service_slug = any (
    array['search','connecta','ai','cloud','commerce','nav','fortress']::text[]
  );
$function$;

revoke all on function public.iz_one_public_runtime_status() from public;
grant execute on function public.iz_one_public_runtime_status() to anon, authenticated, service_role;
