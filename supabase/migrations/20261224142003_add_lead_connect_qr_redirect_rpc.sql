create or replace function public.lead_connect_resolve_and_log_qr(
 p_code text, p_referrer_host text default null, p_device_category text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_qr_id uuid; v_campaign_id uuid; v_customer_id uuid; v_destination_url text; v_approved_domains text[]; v_host text; v_device text;
begin
 if p_code is null or p_code !~ '^[a-z0-9][a-z0-9-]{2,62}$' then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 select q.id,q.campaign_id,q.customer_id,q.destination_url,c.approved_domains
 into v_qr_id,v_campaign_id,v_customer_id,v_destination_url,v_approved_domains
 from lead_connect.qr_codes q
 join lead_connect.campaigns p on p.id=q.campaign_id and p.customer_id=q.customer_id
 join lead_connect.customers c on c.id=q.customer_id
 where q.code=p_code and q.status='active' and p.status='active' and c.customer_status in ('pilot','active') limit 1;
 if v_qr_id is null then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 v_host := lower(substring(v_destination_url from '^https://([^/?#]+)'));
 if v_host is null or not (v_host = any(v_approved_domains)) then return jsonb_build_object('ok',false,'reason','destination_not_approved'); end if;
 v_device := case when p_device_category in ('mobile','tablet','desktop') then p_device_category else 'other' end;
 insert into lead_connect.scan_events(customer_id,campaign_id,qr_code_id,referrer_host,device_category)
 values(v_customer_id,v_campaign_id,v_qr_id,case when p_referrer_host ~ '^[a-zA-Z0-9.-]{1,253}$' then lower(p_referrer_host) else null end,v_device);
 return jsonb_build_object('ok',true,'destination_url',v_destination_url);
end; $$;
revoke all on function public.lead_connect_resolve_and_log_qr(text,text,text) from public,anon,authenticated;
grant execute on function public.lead_connect_resolve_and_log_qr(text,text,text) to service_role;
