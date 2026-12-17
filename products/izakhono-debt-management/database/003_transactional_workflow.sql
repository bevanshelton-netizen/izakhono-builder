-- IZAKHONO DEBT OS — durable workflow state and append-only event store.
-- Development migration only. Apply after 001 and 002 in a disposable PostgreSQL database.
-- The trusted server must resolve tenant and actor from authenticated membership.
-- app.tenant_id is a transaction-scoped RLS selector, NOT an authentication mechanism.

CREATE TABLE workflow_subject_states (
  subject_id uuid NOT NULL,
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  subject_type text NOT NULL CHECK (subject_type IN (
    'creditor_onboarding','mandate','case_review','account_lifecycle'
  )),
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, subject_id),
  UNIQUE (subject_id, organisation_id)
);

CREATE TABLE workflow_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  event_id text NOT NULL,
  subject_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action text NOT NULL,
  from_status text NOT NULL,
  to_status text NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workflow_events_idempotency_unique UNIQUE (organisation_id, event_id),
  FOREIGN KEY (organisation_id, subject_id)
    REFERENCES workflow_subject_states(organisation_id, subject_id),
  FOREIGN KEY (actor_user_id, organisation_id)
    REFERENCES app_users(id, organisation_id)
);

CREATE INDEX workflow_events_subject_time_idx
  ON workflow_events (organisation_id, subject_id, occurred_at DESC);

ALTER TABLE workflow_subject_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY workflow_subject_states_tenant_policy ON workflow_subject_states
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));
CREATE POLICY workflow_events_tenant_policy ON workflow_events
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));

ALTER TABLE workflow_subject_states FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow_events FORCE ROW LEVEL SECURITY;

CREATE FUNCTION prevent_workflow_event_update_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'workflow_events is append-only';
END;
$$;
CREATE TRIGGER workflow_events_no_update_delete
  BEFORE UPDATE OR DELETE ON workflow_events
  FOR EACH ROW EXECUTE FUNCTION prevent_workflow_event_update_delete();
