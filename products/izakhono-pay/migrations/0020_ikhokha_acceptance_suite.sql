create or replace function public.pay_run_acceptance_suite()
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_run uuid;
  v_pass int := 0;
  v_fail int := 0;
  v_reference text;
  v_provider_payment_id text;
  v_recon jsonb;
  v_refund jsonb;
  v_dispute jsonb;
  v_settlement jsonb;
  v_update jsonb;
begin
  insert into public.pay_acceptance_runs(suite,status,environment,started_at)
  values('ikhokha_payment_lifecycle','running','controlled-pilot',now())
  returning id into v_run;

  v_reference := 'ACCEPTANCE-IKHOKHA-' || v_run::text;
  v_provider_payment_id := 'acceptance_ikhokha_' || replace(v_run::text,'-','');

  perform public.pay_create_transaction(v_reference,1000,'ZAR',v_reference,null,'ikhokha');
  v_pass := v_pass + 1;

  select public.pay_update_transaction_status(
    v_reference,'succeeded','payment_link_paid',v_provider_payment_id
  ) into v_update;
  if coalesce(v_update->>'status','') = 'succeeded' then
    v_pass := v_pass + 1;
  else
    v_fail := v_fail + 1;
  end if;

  select public.pay_reconcile_transaction(
    v_reference,1000,0,'ikhokha',v_provider_payment_id,null
  ) into v_recon;
  if coalesce(v_recon->>'status','') in ('matched','created') then
    v_pass := v_pass + 1;
  else
    v_fail := v_fail + 1;
  end if;

  select public.pay_create_refund(
    v_reference,250,'ZAR',v_reference || ':refund','ikhokha','acceptance_test'
  ) into v_refund;
  if coalesce(v_refund->>'status','') = 'requested' then
    v_pass := v_pass + 1;
  else
    v_fail := v_fail + 1;
  end if;

  select public.pay_record_dispute(
    'ikhokha','acceptance_dispute_' || replace(v_run::text,'-',''),
    v_reference,1000,'ZAR','opened','acceptance_test'
  ) into v_dispute;
  if v_dispute->>'status' is not null then
    v_pass := v_pass + 1;
  else
    v_fail := v_fail + 1;
  end if;

  select public.pay_record_settlement(
    'ikhokha','acceptance-settlement-' || v_run::text,
    now(),'ZAR',1000,0,1000
  ) into v_settlement;
  if v_settlement->>'status' = 'received' then
    v_pass := v_pass + 1;
  else
    v_fail := v_fail + 1;
  end if;

  update public.pay_acceptance_runs
  set status = case when v_fail=0 then 'passed' else 'failed' end,
      completed_at = now(),
      summary = jsonb_build_object(
        'passed',v_pass,'failed',v_fail,'provider','ikhokha',
        'money_movement',false,'transaction_update',v_update,
        'reconciliation',v_recon,'refund',v_refund,
        'dispute',v_dispute,'settlement',v_settlement
      )
  where id=v_run;

  return jsonb_build_object(
    'run_id',v_run,'suite','ikhokha_payment_lifecycle',
    'status',case when v_fail=0 then 'passed' else 'failed' end,
    'passed',v_pass,'failed',v_fail,'provider','ikhokha','money_movement',false
  );
exception when others then
  if v_run is not null then
    update public.pay_acceptance_runs
    set status='failed',completed_at=now(),
        summary=jsonb_build_object(
          'passed',v_pass,'failed',v_fail+1,'provider','ikhokha',
          'money_movement',false,'error',sqlerrm
        )
    where id=v_run;
  end if;
  return jsonb_build_object(
    'run_id',v_run,'suite','ikhokha_payment_lifecycle',
    'status','failed','passed',v_pass,'failed',v_fail+1,
    'provider','ikhokha','money_movement',false,'error',sqlerrm
  );
end;
$function$;
