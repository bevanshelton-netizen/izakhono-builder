-- PROPOSAL ONLY — reviewed schema/RPC design; DO NOT APPLY without explicit approval.
-- Extends the existing one.node_registry / one.node_events schema confirmed by metadata-only inspection.
-- All functions are SECURITY INVOKER. The application must perform owner authorization before
-- calling key-enrollment/rotation/revocation RPCs. Only service_role receives execute/table grants.

ALTER TABLE one.node_registry
  ADD COLUMN IF NOT EXISTS health_evidence_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS security_evidence_verified boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS one.node_attestation_keys (
  key_id text PRIMARY KEY,
  node_id text NOT NULL REFERENCES one.node_registry(node_id) ON DELETE RESTRICT,
  algorithm text NOT NULL CHECK (algorithm = 'Ed25519'),
  public_key_pem text NOT NULL,
  fingerprint text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'rotated')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK ((status = 'active' AND revoked_at IS NULL) OR status <> 'active')
);

CREATE UNIQUE INDEX IF NOT EXISTS node_attestation_one_active_key_per_node
  ON one.node_attestation_keys(node_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS one.node_attestation_challenges (
  challenge_id uuid PRIMARY KEY,
  nonce text NOT NULL UNIQUE,
  node_id text NOT NULL REFERENCES one.node_registry(node_id) ON DELETE RESTRICT,
  workload_id text NOT NULL,
  environment text NOT NULL,
  release_digest text NOT NULL CHECK (release_digest ~* '^sha256:[a-f0-9]{64}$'),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '60 seconds')
);

CREATE INDEX IF NOT EXISTS node_attestation_challenges_node_expiry
  ON one.node_attestation_challenges(node_id, expires_at);

CREATE TABLE IF NOT EXISTS one.node_attestation_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL UNIQUE REFERENCES one.node_attestation_challenges(challenge_id) ON DELETE RESTRICT,
  node_id text NOT NULL REFERENCES one.node_registry(node_id) ON DELETE RESTRICT,
  workload_id text NOT NULL,
  environment text NOT NULL,
  release_digest text NOT NULL CHECK (release_digest ~* '^sha256:[a-f0-9]{64}$'),
  key_id text NOT NULL REFERENCES one.node_attestation_keys(key_id) ON DELETE RESTRICT,
  key_fingerprint text NOT NULL,
  statement_digest text NOT NULL CHECK (statement_digest ~* '^[a-f0-9]{64}$'),
  statement jsonb NOT NULL,
  evidence jsonb NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS node_attestation_evidence_node_verified
  ON one.node_attestation_evidence(node_id, verified_at DESC);

ALTER TABLE one.node_attestation_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE one.node_attestation_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE one.node_attestation_evidence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON one.node_attestation_keys, one.node_attestation_challenges, one.node_attestation_evidence FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON one.node_attestation_keys TO service_role;
GRANT SELECT, INSERT, UPDATE ON one.node_attestation_challenges TO service_role;
GRANT SELECT, INSERT ON one.node_attestation_evidence TO service_role;

CREATE OR REPLACE FUNCTION one.enroll_node_attestation_key(p_key jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
DECLARE v_key_id text; v_node_id text;
BEGIN
  v_key_id := nullif(btrim(p_key->>'key_id'), '');
  v_node_id := nullif(btrim(p_key->>'node_id'), '');
  IF v_key_id IS NULL OR v_node_id IS NULL OR p_key->>'algorithm' <> 'Ed25519'
     OR nullif(p_key->>'public_key_pem','') IS NULL OR nullif(p_key->>'fingerprint','') IS NULL THEN
    RAISE EXCEPTION 'valid_ed25519_key_record_required' USING ERRCODE='22023';
  END IF;
  IF EXISTS (SELECT 1 FROM one.node_attestation_keys WHERE node_id=v_node_id AND status='active') THEN
    RAISE EXCEPTION 'active_node_key_exists_rotate_or_revoke_first' USING ERRCODE='23505';
  END IF;
  INSERT INTO one.node_attestation_keys(key_id,node_id,algorithm,public_key_pem,fingerprint,metadata)
  VALUES(v_key_id,v_node_id,'Ed25519',p_key->>'public_key_pem',p_key->>'fingerprint',coalesce(p_key->'metadata','{}'::jsonb));
  RETURN jsonb_build_object('ok',true,'key_id',v_key_id,'node_id',v_node_id);
END $$;

CREATE OR REPLACE FUNCTION one.rotate_node_attestation_key(p_old_key_id text, p_key jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
DECLARE v_old one.node_attestation_keys%ROWTYPE; v_new_id text;
BEGIN
  SELECT * INTO v_old FROM one.node_attestation_keys WHERE key_id=p_old_key_id FOR UPDATE;
  IF NOT FOUND OR v_old.status <> 'active' THEN RAISE EXCEPTION 'active_old_key_required' USING ERRCODE='22023'; END IF;
  v_new_id := nullif(btrim(p_key->>'key_id'),'');
  IF v_new_id IS NULL OR p_key->>'node_id' <> v_old.node_id OR p_key->>'algorithm' <> 'Ed25519'
     OR nullif(p_key->>'public_key_pem','') IS NULL OR nullif(p_key->>'fingerprint','') IS NULL THEN
    RAISE EXCEPTION 'valid_replacement_key_for_same_node_required' USING ERRCODE='22023';
  END IF;
  UPDATE one.node_attestation_keys SET status='rotated',revoked_at=now() WHERE key_id=p_old_key_id;
  INSERT INTO one.node_attestation_keys(key_id,node_id,algorithm,public_key_pem,fingerprint,metadata)
  VALUES(v_new_id,v_old.node_id,'Ed25519',p_key->>'public_key_pem',p_key->>'fingerprint',coalesce(p_key->'metadata','{}'::jsonb));
  RETURN jsonb_build_object('ok',true,'old_key_id',p_old_key_id,'key_id',v_new_id,'node_id',v_old.node_id);
END $$;

CREATE OR REPLACE FUNCTION one.revoke_node_attestation_key(p_key_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
DECLARE v_node_id text;
BEGIN
  UPDATE one.node_attestation_keys SET status='revoked',revoked_at=now()
   WHERE key_id=p_key_id AND status='active' RETURNING node_id INTO v_node_id;
  IF v_node_id IS NULL THEN RAISE EXCEPTION 'active_key_not_found' USING ERRCODE='P0002'; END IF;
  UPDATE one.node_registry SET state='registered',health='unknown',security_posture='unknown',
    health_evidence_verified=false,security_evidence_verified=false,revision=NULL,updated_at=now()
   WHERE node_id=v_node_id;
  INSERT INTO one.node_events(node_id,event_type,payload)
   VALUES(v_node_id,'node.attestation.key_revoked',jsonb_build_object('key_id',p_key_id));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'key_id',p_key_id);
END $$;

CREATE OR REPLACE FUNCTION one.create_node_attestation_challenge(p_challenge jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
DECLARE v_row one.node_attestation_challenges%ROWTYPE;
BEGIN
  INSERT INTO one.node_attestation_challenges(challenge_id,nonce,node_id,workload_id,environment,release_digest,issued_at,expires_at)
  VALUES((p_challenge->>'challenge_id')::uuid,p_challenge->>'nonce',p_challenge->>'node_id',
    p_challenge->>'workload_id',p_challenge->>'environment',p_challenge->>'release_digest',
    (p_challenge->>'issued_at')::timestamptz,(p_challenge->>'expires_at')::timestamptz)
  RETURNING * INTO v_row;
  RETURN to_jsonb(v_row);
END $$;

CREATE OR REPLACE FUNCTION one.read_node_attestation_challenge(p_challenge_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
  SELECT to_jsonb(c) FROM one.node_attestation_challenges c WHERE c.challenge_id=p_challenge_id
$$;

CREATE OR REPLACE FUNCTION one.get_active_node_attestation_key(p_node_id text,p_key_id text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
  SELECT to_jsonb(k) FROM one.node_attestation_keys k
   WHERE k.node_id=p_node_id AND k.key_id=p_key_id AND k.status='active' AND k.algorithm='Ed25519'
$$;

CREATE OR REPLACE FUNCTION one.commit_verified_node_attestation(p_attestation jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, one AS $$
DECLARE
  v_challenge one.node_attestation_challenges%ROWTYPE;
  v_key one.node_attestation_keys%ROWTYPE;
  v_node_id text := p_attestation->>'node_id';
  v_key_id text := p_attestation->>'key_id';
  v_challenge_id uuid := (p_attestation->>'challenge_id')::uuid;
BEGIN
  SELECT * INTO v_challenge FROM one.node_attestation_challenges
   WHERE challenge_id=v_challenge_id FOR UPDATE;
  IF NOT FOUND OR v_challenge.used_at IS NOT NULL OR v_challenge.expires_at <= now() THEN
    RAISE EXCEPTION 'challenge_missing_expired_or_consumed' USING ERRCODE='22023';
  END IF;
  IF coalesce(p_attestation->'evidence'->>'health_verified','false') <> 'true'
     OR coalesce(p_attestation->'evidence'->>'security_verified','false') <> 'true'
     OR length(coalesce(p_attestation->>'statement_digest','')) <> 64
     OR translate(lower(coalesce(p_attestation->>'statement_digest','')), '0123456789abcdef', '') <> ''
     OR v_challenge.node_id IS DISTINCT FROM v_node_id
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR coalesce(p_attestation->>'key_fingerprint','') = '' THEN
    RAISE EXCEPTION 'independent_evidence_and_statement_digest_required' USING ERRCODE='22023';
  END IF;
  IF v_challenge.node_id IS DISTINCT FROM v_node_id
     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR coalesce(p_attestation->>'key_fingerprint','') = '' THEN
    RAISE EXCEPTION 'independent_evidence_and_statement_digest_required' USING ERRCODE='22023';
  END IF;
  IF v_challenge.node_id IS DISTINCT FROM v_node_id
     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR v_challenge.node_id IS DISTINCT FROM v_node_id
     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR coalesce(p_attestation->>'key_fingerprint','') = '' THEN
    RAISE EXCEPTION 'independent_evidence_and_statement_digest_required' USING ERRCODE='22023';
  END IF;
  IF v_challenge.node_id IS DISTINCT FROM v_node_id
     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.

     OR coalesce(p_attestation->>'key_fingerprint','') = '' THEN
    RAISE EXCEPTION 'independent_evidence_and_statement_digest_required' USING ERRCODE='22023';
  END IF;
  IF v_challenge.node_id IS DISTINCT FROM v_node_id
     OR v_challenge.workload_id IS DISTINCT FROM p_attestation->>'workload_id'
     OR v_challenge.environment IS DISTINCT FROM p_attestation->>'environment'
     OR v_challenge.release_digest IS DISTINCT FROM p_attestation->>'release_digest'
     OR v_challenge.nonce IS DISTINCT FROM p_attestation->>'nonce' THEN
    RAISE EXCEPTION 'attestation_challenge_binding_mismatch' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_key FROM one.node_attestation_keys
   WHERE key_id=v_key_id AND node_id=v_node_id AND status='active' FOR UPDATE;
  IF NOT FOUND OR v_key.fingerprint IS DISTINCT FROM p_attestation->>'key_fingerprint' THEN
    RAISE EXCEPTION 'active_attestation_key_required' USING ERRCODE='42501';
  END IF;
  UPDATE one.node_attestation_challenges SET used_at=now() WHERE challenge_id=v_challenge_id;
  INSERT INTO one.node_attestation_evidence(challenge_id,node_id,workload_id,environment,release_digest,key_id,
    key_fingerprint,statement_digest,statement,evidence,verified_at)
  VALUES(v_challenge_id,v_node_id,p_attestation->>'workload_id',p_attestation->>'environment',
    p_attestation->>'release_digest',v_key_id,p_attestation->>'key_fingerprint',
    p_attestation->>'statement_digest',p_attestation->'statement',p_attestation->'evidence',
    (p_attestation->>'verified_at')::timestamptz);
  UPDATE one.node_registry SET state='ready',health='healthy',security_posture='ready',
    health_evidence_verified=true,security_evidence_verified=true,
    revision=p_attestation->>'release_digest',last_seen_at=now(),updated_at=now()
   WHERE node_id=v_node_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'node_registry_entry_missing' USING ERRCODE='P0002'; END IF;
  INSERT INTO one.node_events(node_id,event_type,payload)
  VALUES(v_node_id,'node.attestation.verified',jsonb_build_object(
    'challenge_id',v_challenge_id,'key_id',v_key_id,'release_digest',p_attestation->>'release_digest',
    'statement_digest',p_attestation->>'statement_digest','verified_at',p_attestation->>'verified_at'));
  RETURN jsonb_build_object('ok',true,'node_id',v_node_id,'challenge_id',v_challenge_id);
END $$;

REVOKE ALL ON FUNCTION one.enroll_node_attestation_key(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.rotate_node_attestation_key(text,jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.revoke_node_attestation_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.create_node_attestation_challenge(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.read_node_attestation_challenge(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.get_active_node_attestation_key(text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION one.commit_verified_node_attestation(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION one.enroll_node_attestation_key(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.rotate_node_attestation_key(text,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.revoke_node_attestation_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION one.create_node_attestation_challenge(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION one.read_node_attestation_challenge(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION one.get_active_node_attestation_key(text,text) TO service_role;
GRANT EXECUTE ON FUNCTION one.commit_verified_node_attestation(jsonb) TO service_role;

-- Production promotion gate: peer review, CLI migration generation, explicit owner approval,
-- migration apply, schema/RLS/grant verification, adapter tests, then a separate deploy review.
