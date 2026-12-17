-- IZAKHONO DEBT OS — workflow history extension.
-- Apply after 001_initial_schema.sql in a disposable development database first.
-- No debtor identity/contact data is stored in these workflow event records.

CREATE TABLE creditor_onboarding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','under_review','approved_for_setup','active','rejected','suspended')),
  submitted_by uuid,
  approved_by uuid,
  company_identity_verified boolean NOT NULL DEFAULT false,
  representative_authority_verified boolean NOT NULL DEFAULT false,
  creditor_bank_details_verified boolean NOT NULL DEFAULT false,
  privacy_operator_terms_accepted boolean NOT NULL DEFAULT false,
  registration_requirements_reviewed boolean NOT NULL DEFAULT false,
  applicable_registration_evidence_verified boolean NOT NULL DEFAULT false,
  legal_review_complete boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (submitted_by, organisation_id) REFERENCES app_users(id, organisation_id),
  FOREIGN KEY (approved_by, organisation_id) REFERENCES app_users(id, organisation_id),
  CHECK (approved_by IS NULL OR submitted_by IS NULL OR approved_by <> submitted_by),
  UNIQUE (id, organisation_id),
  UNIQUE (organisation_id)
);

CREATE TABLE creditor_onboarding_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  onboarding_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'creditor.onboarding_submitted','creditor.onboarding_approved_for_setup',
    'creditor.activated','creditor.rejected','creditor.suspended'
  )),
  from_status text,
  to_status text NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (onboarding_id, organisation_id) REFERENCES creditor_onboarding(id, organisation_id),
  FOREIGN KEY (actor_user_id, organisation_id) REFERENCES app_users(id, organisation_id)
);

CREATE TABLE mandate_workflow_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  mandate_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'mandate.submitted','mandate.approved','mandate.rejected','mandate.revoked','mandate.expired'
  )),
  from_status text,
  to_status text NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (mandate_id, organisation_id) REFERENCES mandates(id, organisation_id),
  FOREIGN KEY (actor_user_id, organisation_id) REFERENCES app_users(id, organisation_id)
);

CREATE TABLE case_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  case_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'case.review_submitted','case.review_approved_for_eligibility_check',
    'case.review_rejected','case.review_held','case.review_reopened'
  )),
  from_status text,
  to_status text NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL,
  FOREIGN KEY (case_id, organisation_id) REFERENCES cases(id, organisation_id),
  FOREIGN KEY (actor_user_id, organisation_id) REFERENCES app_users(id, organisation_id)
);

CREATE INDEX creditor_onboarding_events_org_time_idx ON creditor_onboarding_events (organisation_id, occurred_at DESC);
CREATE INDEX mandate_workflow_events_subject_time_idx ON mandate_workflow_events (organisation_id, mandate_id, occurred_at DESC);
CREATE INDEX case_review_events_subject_time_idx ON case_review_events (organisation_id, case_id, occurred_at DESC);

ALTER TABLE creditor_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE creditor_onboarding_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE mandate_workflow_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE case_review_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY creditor_onboarding_tenant_policy ON creditor_onboarding
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));
CREATE POLICY creditor_onboarding_events_tenant_policy ON creditor_onboarding_events
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));
CREATE POLICY mandate_workflow_events_tenant_policy ON mandate_workflow_events
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));
CREATE POLICY case_review_events_tenant_policy ON case_review_events
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));
ALTER TABLE creditor_onboarding FORCE ROW LEVEL SECURITY;
ALTER TABLE creditor_onboarding_events FORCE ROW LEVEL SECURITY;
ALTER TABLE mandate_workflow_events FORCE ROW LEVEL SECURITY;
ALTER TABLE case_review_events FORCE ROW LEVEL SECURITY;

-- History is append-only. Current-state rows may change only through audited transactions.
CREATE FUNCTION prevent_workflow_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'workflow history is append-only';
END;
$$;
CREATE TRIGGER creditor_onboarding_events_no_update_delete
  BEFORE UPDATE OR DELETE ON creditor_onboarding_events
  FOR EACH ROW EXECUTE FUNCTION prevent_workflow_event_mutation();
CREATE TRIGGER mandate_workflow_events_no_update_delete
  BEFORE UPDATE OR DELETE ON mandate_workflow_events
  FOR EACH ROW EXECUTE FUNCTION prevent_workflow_event_mutation();
CREATE TRIGGER case_review_events_no_update_delete
  BEFORE UPDATE OR DELETE ON case_review_events
  FOR EACH ROW EXECUTE FUNCTION prevent_workflow_event_mutation();
