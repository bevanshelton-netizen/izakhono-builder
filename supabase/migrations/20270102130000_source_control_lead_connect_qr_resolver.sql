-- Keep the QR resolver implementation in source control alongside the Edge Function.
-- This RPC is deliberately callable only by the trusted redirect Edge Function's service role.
create or replace function lead_connect.lead_connect_resolve_and_log_qr(
  p_code text,
  p_referrer_host text default null,
  p_device_category text default 'other'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, lead_connect
as $function$
declare
  v_qr record;
  v_host text;
  v_domain text;
begin
  if p_code is null or p_code !~ '^[a-z0-9][a-z0-9-]{2,62}$' then
    return jsonb_build_object('ok', false);
  end if;

  if p_device_category not in ('mobile', 'tablet', 'desktop', 'other') then
    p_device_category := 'other';
  end if;

  select
    q.id as qr_code_id,
    q.customer_id,
    q.campaign_id,
    q.destination_url,
    c.status as campaign_status,
    c.starts_at,
    c.ends_at,
    cu.customer_status,
    cu.approved_domains
  into v_qr
  from lead_connect.qr_codes q
  join lead_connect.campaigns c
    on c.id = q.campaign_id
   and c.customer_id = q.customer_id
  join lead_connect.customers cu
    on cu.id = q.customer_id
  where q.code = p_code
    and q.status = 'active'
    and c.status = 'active'
    and cu.customer_status in ('pilot', 'active')
    and (c.starts_at is null or c.starts_at <= now())
    and (c.ends_at is null or c.ends_at > now())
    and q.destination_url = c.destination_url
  limit 1;

  if not found then
    return jsonb_build_object('ok', false);
  end if;

  -- Only redirect to HTTPS destinations whose host is explicitly approved
  -- for this customer. The destination is stored by the trusted campaign workflow.
  v_host := lower(split_part(split_part(
    regexp_replace(v_qr.destination_url, '^https://', '', 'i'), '/', 1
  ), ':', 1));

  if v_host = '' or v_qr.destination_url !~* '^https://' then
    return jsonb_build_object('ok', false);
  end if;

  if coalesce(array_length(v_qr.approved_domains, 1), 0) = 0 then
    return jsonb_build_object('ok', false);
  end if;

  if not exists (
    select 1
    from unnest(v_qr.approved_domains) as approved(domain)
    where v_host = lower(approved.domain)
       or v_host like '%.' || lower(approved.domain)
  ) then
    return jsonb_build_object('ok', false);
  end if;

  insert into lead_connect.scan_events (
    customer_id, campaign_id, qr_code_id, referrer_host, device_category, metadata
  ) values (
    v_qr.customer_id,
    v_qr.campaign_id,
    v_qr.qr_code_id,
    case
      when p_referrer_host is not null
       and length(p_referrer_host) <= 253
       and p_referrer_host ~ '^[A-Za-z0-9.-]+$'
      then lower(p_referrer_host)
      else null
    end,
    p_device_category,
    '{}'::jsonb
  );

  return jsonb_build_object('ok', true, 'destination_url', v_qr.destination_url);
end;
$function$;

revoke all on function lead_connect.lead_connect_resolve_and_log_qr(text, text, text)
  from public, anon, authenticated;
grant execute on function lead_connect.lead_connect_resolve_and_log_qr(text, text, text)
  to service_role;
