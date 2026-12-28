INSERT INTO fortress_assurance_cycles (tenant_id,cycle_id,cycle_number,started_at)
VALUES ('tenant-ci','cycle-ci',1,now());
INSERT INTO fortress_assurance_snapshots
(tenant_id,cycle_id,cycle_number,snapshot_number,previous_digest,snapshot_digest,state_json,recorded_at)
VALUES ('tenant-ci','cycle-ci',1,1,NULL,repeat('a',64),'{"schemaVersion":"1.0"}'::jsonb,now());
INSERT INTO fortress_assurance_events
(tenant_id,cycle_id,event_id,event_type,layer_id,occurred_at,detail)
VALUES ('tenant-ci','cycle-ci','event-ci','LAYER_STATUS_CHANGED',1,now(),'schema integration test');

DO $$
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
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO fortress_assurance_events
      (tenant_id,cycle_id,event_id,event_type,layer_id,occurred_at,detail)
    VALUES ('tenant-other','cycle-ci','cross-tenant','GUARDIAN_SIGNAL',1,now(),'must fail');
    RAISE EXCEPTION 'cross-tenant foreign key unexpectedly accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    NULL;
  END;
END $$;
