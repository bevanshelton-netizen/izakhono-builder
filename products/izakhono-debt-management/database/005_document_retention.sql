-- IZAKHONO DEBT OS — auditable document retention execution state.
-- Development migration only. Apply after 001–004 in disposable PostgreSQL.
-- Object deletion is performed by a trusted private-storage adapter only after
-- both audit transactions commit. No production data or storage is touched here.

ALTER TABLE account_documents
  ADD COLUMN retention_until date,
  ADD COLUMN legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN malware_scan_status text NOT NULL DEFAULT 'pending'
    CHECK (malware_scan_status IN ('pending','clean','infected','error')),
  ADD COLUMN deletion_state text NOT NULL DEFAULT 'active'
    CHECK (deletion_state IN ('active','approved_pending','deleting','deleted','delete_failed')),
  ADD COLUMN retention_approval_id text,
  ADD COLUMN deletion_claim_id text,
  ADD COLUMN deleted_at timestamptz,
  ADD CONSTRAINT account_documents_id_tenant_unique UNIQUE (id, organisation_id),
  ADD CONSTRAINT account_documents_deletion_state_consistency CHECK (
    (deletion_state = 'deleted' AND deleted_at IS NOT NULL) OR
    (deletion_state <> 'deleted' AND deleted_at IS NULL)
  );

CREATE UNIQUE INDEX account_documents_retention_approval_unique
  ON account_documents(organisation_id, retention_approval_id)
  WHERE retention_approval_id IS NOT NULL;
CREATE UNIQUE INDEX account_documents_deletion_claim_unique
  ON account_documents(organisation_id, deletion_claim_id)
  WHERE deletion_claim_id IS NOT NULL;

CREATE TABLE document_retention_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL,
  document_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN (
    'retention.approved','retention.deletion_claimed',
    'retention.storage_deleted','retention.storage_delete_failed'
  )),
  approval_id text,
  claim_id text,
  reason text,
  detail text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (document_id, organisation_id)
    REFERENCES account_documents(id, organisation_id),
  FOREIGN KEY (actor_user_id, organisation_id)
    REFERENCES app_users(id, organisation_id),
  CHECK (event_type <> 'retention.approved' OR (approval_id IS NOT NULL AND reason IS NOT NULL)),
  CHECK (event_type <> 'retention.deletion_claimed' OR (approval_id IS NOT NULL AND claim_id IS NOT NULL))
);
CREATE INDEX document_retention_events_tenant_document_time_idx
  ON document_retention_events(organisation_id, document_id, occurred_at DESC);

ALTER TABLE document_retention_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_retention_events FORCE ROW LEVEL SECURITY;
CREATE POLICY document_retention_events_tenant_policy ON document_retention_events
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));

CREATE FUNCTION prevent_document_retention_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'document_retention_events is append-only';
END;
$$;
CREATE TRIGGER document_retention_events_no_update_delete
  BEFORE UPDATE OR DELETE ON document_retention_events
  FOR EACH ROW EXECUTE FUNCTION prevent_document_retention_event_mutation();

-- Once a deletion claim has been committed, a new legal hold cannot race the
-- storage operation. The claim transaction must SELECT ... FOR UPDATE and
-- commit the 'deleting' state plus its immutable intent event before deletion.
CREATE FUNCTION guard_document_retention_state()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.deletion_state IN ('deleting','deleted') AND (
       NEW.legal_hold IS DISTINCT FROM OLD.legal_hold OR
       NEW.object_key IS DISTINCT FROM OLD.object_key OR
       NEW.retention_until IS DISTINCT FROM OLD.retention_until OR
       NEW.organisation_id IS DISTINCT FROM OLD.organisation_id OR
       NEW.id IS DISTINCT FROM OLD.id
     ) THEN
    RAISE EXCEPTION 'document scope, object identity and legal hold are immutable after deletion is claimed';
  END IF;
  IF OLD.deletion_state = 'deleted' AND NEW.deletion_state <> 'deleted' THEN
    RAISE EXCEPTION 'deleted documents cannot return to an active retention state';
  END IF;
  IF NEW.deletion_state = 'approved_pending' AND NOT EXISTS (
    SELECT 1 FROM document_retention_events e
     WHERE e.organisation_id = NEW.organisation_id
       AND e.document_id = NEW.id
       AND e.event_type = 'retention.approved'
       AND e.approval_id = NEW.retention_approval_id
  ) THEN
    RAISE EXCEPTION 'retention approval audit must exist before approval state';
  END IF;
  IF NEW.deletion_state = 'deleting' AND
     (NEW.legal_hold OR NEW.retention_until IS NULL OR NEW.retention_until > CURRENT_DATE OR
      NEW.deletion_claim_id IS NULL OR NEW.retention_approval_id IS NULL OR
      NOT EXISTS (
        SELECT 1 FROM document_retention_events e
         WHERE e.organisation_id = NEW.organisation_id
           AND e.document_id = NEW.id
           AND e.event_type = 'retention.approved'
           AND e.approval_id = NEW.retention_approval_id
      ) OR
      NOT EXISTS (
        SELECT 1 FROM document_retention_events e
         WHERE e.organisation_id = NEW.organisation_id
           AND e.document_id = NEW.id
           AND e.event_type = 'retention.deletion_claimed'
           AND e.approval_id = NEW.retention_approval_id
           AND e.claim_id = NEW.deletion_claim_id
      )) THEN
    RAISE EXCEPTION 'document is not eligible for a fully audited deletion claim';
  END IF;
  IF NEW.deletion_state = 'deleted' AND OLD.deletion_state <> 'deleting' THEN
    RAISE EXCEPTION 'document must be claimed before marking storage deleted';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER account_documents_retention_state_guard
  BEFORE UPDATE ON account_documents
  FOR EACH ROW EXECUTE FUNCTION guard_document_retention_state();

-- Runtime role must be non-superuser, NOBYPASSRLS and not table owner.
-- Do not grant direct browser access or direct DELETE permission on documents.


CREATE FUNCTION prevent_account_document_row_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'document metadata is retained as an audit tombstone; use retention workflow';
END;
$$;
CREATE TRIGGER account_documents_no_direct_delete
  BEFORE DELETE ON account_documents
  FOR EACH ROW EXECUTE FUNCTION prevent_account_document_row_delete();
