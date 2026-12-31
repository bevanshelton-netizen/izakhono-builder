-- Fail-closed public SHELTONAIR enquiry guard.
-- Preserve the existing owner API implementation while placing consent and
-- per-email throttling in front of its public enquiry action.

begin;

alter function public.sheltonair_api(text, text, jsonb)
  rename to sheltonair_api_unchecked;

revoke all on function public.sheltonair_api_unchecked(text, text, jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.sheltonair_api(
  p_action text,
  p_token text default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, sheltonair, extensions
as $function$
declare
  v_email text;
  v_recent integer;
begin
  if p_action = 'public_enquiry' then
    -- Keep the existing honeypot behaviour: bots receive a neutral success.
    if coalesce(p_payload->>'website', '') <> '' then
      return jsonb_build_object(
        'accepted', true,
        'message', 'Thank you. Your enquiry has been received.'
      );
    end if;

    -- Consent must be explicit; absent, false, or malformed values fail closed.
    if lower(coalesce(p_payload->>'consent', '')) <> 'true' then
      return jsonb_build_object(
        'error', 'Please provide consent before submitting your cargo enquiry.'
      );
    end if;

    v_email := lower(trim(coalesce(p_payload->>'email', '')));
    if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       or length(v_email) > 180 then
      return jsonb_build_object(
        'error', 'Please complete all required fields and provide a valid email address.'
      );
    end if;

    -- Serialize attempts for this email so concurrent requests cannot evade
    -- the hourly limit. The count is scoped to the public cargo-enquiry table.
    perform pg_advisory_xact_lock(
      hashtextextended('sheltonair-public-enquiry:' || v_email, 0)
    );

    select count(*)::integer
      into v_recent
      from sheltonair.cargo_requirements c
     where lower(c.customer_contact_email) = v_email
       and c.created_at >= now() - interval '1 hour';

    if v_recent >= 3 then
      return jsonb_build_object(
        'error', 'Too many enquiries from this email address. Please try again later.'
      );
    end if;
  end if;

  return public.sheltonair_api_unchecked(p_action, p_token, p_payload);
end;
$function$;

revoke all on function public.sheltonair_api(text, text, jsonb)
  from public;
grant execute on function public.sheltonair_api(text, text, jsonb)
  to anon, authenticated, service_role;

commit;
