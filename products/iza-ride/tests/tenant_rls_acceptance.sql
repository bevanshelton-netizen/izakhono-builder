-- Disposable PostgreSQL integration test. Run as a non-superuser app role.
BEGIN;
DO $$
DECLARE
  tenant_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  tenant_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  account_a uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  account_b uuid := 'bbbbbbbb-0000-4000-8000-000000000001';
  trip_a uuid := 'aaaaaaaa-0000-4000-8000-000000000002';
  trip_b uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  payment_a uuid := 'aaaaaaaa-0000-4000-8000-000000000003';
  payment_b uuid := 'bbbbbbbb-0000-4000-8000-000000000003';
  visible integer;
  rejected boolean := false;
  forced_count integer;
  policy_count integer;
BEGIN
  IF (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'TEST ROLE MUST NOT BYPASS RLS';
  END IF;
  SELECT count(*) INTO forced_count FROM pg_class
    WHERE relnamespace='public'::regnamespace AND relname LIKE 'ride_%' AND relkind='r' AND relforcerowsecurity;
  SELECT count(*) INTO policy_count FROM pg_policies
    WHERE schemaname='public' AND tablename LIKE 'ride_%' AND policyname LIKE '%_tenant_policy';
  IF forced_count <> 17 OR policy_count <> 17 THEN
    RAISE EXCEPTION 'EXPECTED 17 FORCE-RLS TABLES AND POLICIES; GOT % AND %',forced_count,policy_count;
  END IF;

  PERFORM set_config('app.tenant_id',tenant_a::text,true);
  PERFORM set_config('app.actor_subject','fortress-a',true);
  INSERT INTO ride_tenants(id,name,slug) VALUES(tenant_a,'Tenant A','tenant-a');
  INSERT INTO ride_accounts(id,tenant_id,fortress_subject_id,role,display_name,identity_status)
    VALUES(account_a,tenant_a,'fortress-a','passenger','Passenger A','verified');
  INSERT INTO ride_trips(id,tenant_id,passenger_account_id,status,pickup_label,pickup_lat,pickup_lng,dropoff_label,dropoff_lat,dropoff_lng,quoted_fare_minor)
    VALUES(trip_a,tenant_a,account_a,'requested','A pickup',-25.7,27.2,'A dropoff',-25.8,27.3,5000);
  INSERT INTO ride_payments(id,tenant_id,trip_id,provider,external_transaction_id,amount_minor,status)
    VALUES(payment_a,tenant_a,trip_a,'ikhokha','test-a',5000,'paid');
  INSERT INTO ride_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,request_id)
    VALUES(tenant_a,'fortress-a','test.created','trip',trip_a::text,'req-a');

  PERFORM set_config('app.tenant_id',tenant_b::text,true);
  PERFORM set_config('app.actor_subject','fortress-b',true);
  INSERT INTO ride_tenants(id,name,slug) VALUES(tenant_b,'Tenant B','tenant-b');
  INSERT INTO ride_accounts(id,tenant_id,fortress_subject_id,role,display_name,identity_status)
    VALUES(account_b,tenant_b,'fortress-b','passenger','Passenger B','verified');
  INSERT INTO ride_trips(id,tenant_id,passenger_account_id,status,pickup_label,pickup_lat,pickup_lng,dropoff_label,dropoff_lat,dropoff_lng,quoted_fare_minor)
    VALUES(trip_b,tenant_b,account_b,'requested','B pickup',-25.7,27.2,'B dropoff',-25.8,27.3,5000);
  INSERT INTO ride_payments(id,tenant_id,trip_id,provider,external_transaction_id,amount_minor,status)
    VALUES(payment_b,tenant_b,trip_b,'ikhokha','test-b',5000,'paid');
  INSERT INTO ride_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,request_id)
    VALUES(tenant_b,'fortress-b','test.created','trip',trip_b::text,'req-b');

  PERFORM set_config('app.tenant_id','',true);
  SELECT count(*) INTO visible FROM ride_trips;
  IF visible <> 0 THEN RAISE EXCEPTION 'MISSING TENANT CONTEXT EXPOSED TRIP ROWS'; END IF;
  PERFORM set_config('app.tenant_id',tenant_b::text,true);

  SELECT count(*) INTO visible FROM ride_trips WHERE id=trip_a;
  IF visible <> 0 THEN RAISE EXCEPTION 'TENANT B READ TENANT A TRIP'; END IF;
  SELECT count(*) INTO visible FROM ride_payments WHERE id=payment_a;
  IF visible <> 0 THEN RAISE EXCEPTION 'TENANT B READ TENANT A PAYMENT'; END IF;

  BEGIN
    INSERT INTO ride_ledger_entries(tenant_id,trip_id,payment_id,entry_type,amount_minor,idempotency_key)
      VALUES(tenant_b,trip_b,payment_a,'fare_gross',5000,'cross-tenant-payment');
  EXCEPTION WHEN foreign_key_violation THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'CROSS-TENANT LEDGER PAYMENT REFERENCE WAS ACCEPTED'; END IF;

  rejected := false;
  BEGIN
    INSERT INTO ride_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,request_id)
      VALUES(tenant_a,'fortress-b','cross.tenant.write','trip',trip_a::text,'req-forged');
  EXCEPTION WHEN insufficient_privilege THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'CROSS-TENANT AUDIT INSERT WAS ACCEPTED'; END IF;

  rejected := false;
  BEGIN
    UPDATE ride_audit_events SET action='tampered' WHERE tenant_id=tenant_b;
  EXCEPTION WHEN SQLSTATE '55000' THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'AUDIT UPDATE WAS NOT REJECTED'; END IF;

  rejected := false;
  BEGIN
    DELETE FROM ride_audit_events WHERE tenant_id=tenant_b;
  EXCEPTION WHEN SQLSTATE '55000' THEN rejected := true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'AUDIT DELETE WAS NOT REJECTED'; END IF;
END $$;
ROLLBACK;
