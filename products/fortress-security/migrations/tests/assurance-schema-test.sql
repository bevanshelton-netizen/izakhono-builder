CREATE ROLE fortress_assurance_test NOLOGIN;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON fortress_assurance_cycles, fortress_assurance_snapshots, fortress_assurance_events, fortress_assurance_audit_events TO fortress_assurance_test;
BEGIN;
SET ROLE fortress_assurance_test;
SELECT set_config('izakhono.tenant_id','tenant-ci',true);
INSERT INTO fortress_assurance_cycles (tenant_id,cycle_id,cycle_number,started_at)
VALUES ('tenant-ci','cycle-ci',1,now());
INSERT INTO fortress_assurance_snapshots
(tenant_id,cycle_id,cycle_number,snapshot_number,previous_digest,snapshot_digest,state_json,recorded_at)
VALUES ('tenant-ci','cycle-ci',1,1,NULL,repeat('a',64),'{"schemaVersion":"1.0"}'::jsonb,now());
INSERT INTO fortress_assurance_events
(tenant_id,cycle_id,event_id,event_type,layer_id,occurred_at,detail)
VALUES ('tenant-ci','cycle-ci','event-ci','LAYER_STATUS_CHANGED',1,now(),'schema integration test');
INSERT INTO fortress_assurance_audit_events
(tenant_id,event_id,occurred_at,principal_id,action,resource,outcome,reason,evidence_digest)
VALUES ('tenant-ci',repeat('a',24),now(),'owner-ci','assurance:manage','cycle-ci','ALLOWED',NULL,repeat('b',64));

DO $test$
BEGIN
  BEGIN
    UPDATE fortress_assurance_snapshots SET state_json='{}'::jsonb
    WHERE tenant_id='tenant-ci' AND cycle_id='cycle-ci';
    RAISE EXCEPTION 'snapshot update trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'snapshot update trigger did not fire' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM fortress_assurance_snapshots WHERE tenant_id='tenant-ci' AND cycle_id='cycle-ci';
    RAISE EXCEPTION 'snapshot delete trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'snapshot delete trigger did not fire' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE fortress_assurance_events SET detail='tampered'
    WHERE tenant_id='tenant-ci' AND cycle_id='cycle-ci';
    RAISE EXCEPTION 'event update trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'event update trigger did not fire' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM fortress_assurance_events WHERE tenant_id='tenant-ci' AND cycle_id='cycle-ci';
    RAISE EXCEPTION 'event delete trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'event delete trigger did not fire' THEN RAISE; END IF;
  END;


  BEGIN
    UPDATE fortress_assurance_audit_events SET action='tampered'
    WHERE tenant_id='tenant-ci' AND event_id=repeat('a',24);
    RAISE EXCEPTION 'audit update trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'audit update trigger did not fire' THEN RAISE; END IF;
  END;
  BEGIN
    DELETE FROM fortress_assurance_audit_events
    WHERE tenant_id='tenant-ci' AND event_id=repeat('a',24);
    RAISE EXCEPTION 'audit delete trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'audit delete trigger did not fire' THEN RAISE; END IF;
  END;
  BEGIN
    TRUNCATE fortress_assurance_audit_events;
    RAISE EXCEPTION 'audit truncate trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'audit truncate trigger did not fire' THEN RAISE; END IF;
  END;
  BEGIN
    TRUNCATE fortress_assurance_events;
    RAISE EXCEPTION 'event truncate trigger did not fire';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'event truncate trigger did not fire' THEN RAISE; END IF;
  END;
END $test$;

DO $test$
BEGIN
  BEGIN
    INSERT INTO fortress_assurance_events
      (tenant_id,cycle_id,event_id,event_type,layer_id,occurred_at,detail)
    VALUES ('tenant-other','cycle-ci','cross-tenant','GUARDIAN_SIGNAL',1,now(),'must fail');
    RAISE EXCEPTION 'cross-tenant foreign key unexpectedly accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $test$;
COMMIT;
