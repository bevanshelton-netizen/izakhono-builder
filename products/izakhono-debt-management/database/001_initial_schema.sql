-- IZAKHONO DEBT OS — initial logical schema
-- PostgreSQL baseline. Development only; do not load real debtor data before release approval.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name text NOT NULL,
  registration_reference text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  email text NOT NULL UNIQUE,
  display_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('compliance_officer','supervisor','collector','finance','auditor','creditor_admin','creditor_viewer')),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended','closed')),
  mfa_enrolled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organisation_id)
);

CREATE TABLE mandates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  reference text NOT NULL,
  document_object_key text,
  document_sha256 char(64),
  scope jsonb NOT NULL DEFAULT '{}'::jsonb,
  effective_from date,
  effective_to date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','under_review','approved','expired','revoked','rejected')),
  approved_by uuid REFERENCES app_users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, reference),
  UNIQUE (id, organisation_id)
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  mandate_id uuid NOT NULL REFERENCES mandates(id),
  creditor_reference text NOT NULL,
  debtor_reference_token text NOT NULL,
  account_category text NOT NULL CHECK (account_category IN ('education','rental','levy','commercial_invoice','other')),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  principal_amount numeric(14,2) NOT NULL CHECK (principal_amount >= 0),
  verified_balance numeric(14,2) CHECK (verified_balance >= 0),
  review_status text NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','documents_required','under_review','approved','disputed','on_hold','closed','rejected')),
  prescription_review_status text NOT NULL DEFAULT 'not_reviewed' CHECK (prescription_review_status IN ('not_reviewed','review_required','reviewed_clear','uncertain','prescribed_or_barred')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, creditor_reference),
  UNIQUE (id, organisation_id),
  FOREIGN KEY (mandate_id, organisation_id) REFERENCES mandates(id, organisation_id)
);

CREATE TABLE cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  assigned_to uuid REFERENCES app_users(id),
  workflow_status text NOT NULL DEFAULT 'intake' CHECK (workflow_status IN ('intake','validation','awaiting_documents','approved_for_review','contact_hold','engagement','arrangement_proposed','arrangement_active','dispute_review','escalated_for_legal_review','resolved','closed')),
  hold_reason text,
  next_review_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id),
  UNIQUE (id, organisation_id),
  FOREIGN KEY (account_id, organisation_id) REFERENCES accounts(id, organisation_id)
);

CREATE TABLE account_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  object_key text NOT NULL,
  original_filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  sha256 char(64) NOT NULL,
  classification text NOT NULL DEFAULT 'confidential',
  uploaded_by uuid NOT NULL REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, organisation_id) REFERENCES accounts(id, organisation_id)
);

CREATE TABLE ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  entry_type text NOT NULL CHECK (entry_type IN ('principal','interest','permitted_fee','payment','credit','reversal','adjustment')),
  amount numeric(14,2) NOT NULL CHECK (amount <> 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  source_reference text NOT NULL,
  authorised_by uuid REFERENCES app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, organisation_id) REFERENCES accounts(id, organisation_id),
  UNIQUE (id, organisation_id)
);

CREATE TABLE disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  category text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','referred')),
  contact_hold boolean NOT NULL DEFAULT true,
  assigned_to uuid REFERENCES app_users(id),
  resolution_note text,
  resolved_at timestamptz,
  FOREIGN KEY (account_id, organisation_id) REFERENCES accounts(id, organisation_id)
);

CREATE TABLE payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  provider_reference text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  received_at timestamptz NOT NULL,
  reconciliation_status text NOT NULL DEFAULT 'unmatched' CHECK (reconciliation_status IN ('unmatched','matched','exception','reversed')),
  ledger_entry_id uuid REFERENCES ledger_entries(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id, provider_reference),
  FOREIGN KEY (account_id, organisation_id) REFERENCES accounts(id, organisation_id),
  FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id)
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES organisations(id),
  actor_user_id uuid REFERENCES app_users(id),
  action text NOT NULL,
  object_type text NOT NULL,
  object_id uuid,
  reason text,
  outcome text NOT NULL,
  request_id text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX accounts_org_status_idx ON accounts (organisation_id, review_status);
CREATE INDEX cases_org_status_idx ON cases (organisation_id, workflow_status);
CREATE INDEX ledger_account_time_idx ON ledger_entries (account_id, created_at);
CREATE INDEX disputes_account_status_idx ON disputes (account_id, status);
CREATE INDEX audit_org_time_idx ON audit_events (organisation_id, occurred_at DESC);

-- Tenant isolation: the trusted API must set app.tenant_id inside each transaction
-- after authenticating the user and resolving their authorised organisation membership.
-- Never expose the database credential or arbitrary SQL execution to browser clients.
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE mandates ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY organisations_tenant_policy ON organisations
  USING (id::text = current_setting('app.tenant_id', true))
  WITH CHECK (id::text = current_setting('app.tenant_id', true));
CREATE POLICY app_users_tenant_policy ON app_users
  USING (organisation_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (organisation_id::text = current_setting('app.tenant_id', true));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mandates','accounts','cases','account_documents','ledger_entries','disputes','payment_receipts','audit_events']
  LOOP
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organisation_id::text = current_setting(''app.tenant_id'', true)) WITH CHECK (organisation_id::text = current_setting(''app.tenant_id'', true))',
      t || '_tenant_policy', t
    );
  END LOOP;
END $$;

-- FORCE ROW LEVEL SECURITY also subjects table owners to the tenant policies.
-- Superusers and BYPASSRLS roles still bypass RLS; production runtime roles must not
-- have either privilege and must not be table owners.
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
ALTER TABLE app_users FORCE ROW LEVEL SECURITY;
ALTER TABLE mandates FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE cases FORCE ROW LEVEL SECURITY;
ALTER TABLE account_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries FORCE ROW LEVEL SECURITY;
ALTER TABLE disputes FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_receipts FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;

-- Composite tenant foreign keys prevent cross-organisation references even if an API
-- mistakenly supplies a valid UUID belonging to another creditor.
ALTER TABLE app_users ADD CONSTRAINT app_users_id_tenant_unique UNIQUE (id, organisation_id);
ALTER TABLE mandates ADD CONSTRAINT mandates_approver_tenant_fk
  FOREIGN KEY (approved_by, organisation_id) REFERENCES app_users(id, organisation_id);
ALTER TABLE payment_receipts ADD CONSTRAINT payment_receipts_ledger_tenant_fk
  FOREIGN KEY (ledger_entry_id, organisation_id) REFERENCES ledger_entries(id, organisation_id);
ALTER TABLE mandates ADD CONSTRAINT mandates_id_tenant_unique UNIQUE (id, organisation_id);
ALTER TABLE accounts ADD CONSTRAINT accounts_id_tenant_unique UNIQUE (id, organisation_id);
ALTER TABLE account_documents ADD CONSTRAINT account_documents_uploader_tenant_fk
  FOREIGN KEY (uploaded_by, organisation_id) REFERENCES app_users(id, organisation_id);
ALTER TABLE cases ADD CONSTRAINT cases_assignee_tenant_fk
  FOREIGN KEY (assigned_to, organisation_id) REFERENCES app_users(id, organisation_id);
ALTER TABLE disputes ADD CONSTRAINT disputes_assignee_tenant_fk
  FOREIGN KEY (assigned_to, organisation_id) REFERENCES app_users(id, organisation_id);
ALTER TABLE ledger_entries ADD CONSTRAINT ledger_authoriser_tenant_fk
  FOREIGN KEY (authorised_by, organisation_id) REFERENCES app_users(id, organisation_id);
ALTER TABLE audit_events ADD CONSTRAINT audit_actor_tenant_fk
  FOREIGN KEY (actor_user_id, organisation_id) REFERENCES app_users(id, organisation_id);

-- Ledger entries are immutable. Corrections must be represented by a new reversal
-- or adjustment entry with its own authorisation and audit event.
CREATE FUNCTION prevent_ledger_entry_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only; use a reversal or adjustment';
END;
$$;
CREATE TRIGGER ledger_entries_no_update_delete BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_ledger_entry_mutation();

-- Append-only audit history. Privileged retention/export procedures must be separately reviewed.
CREATE FUNCTION prevent_audit_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;
CREATE TRIGGER audit_events_no_update BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_event_mutation();
