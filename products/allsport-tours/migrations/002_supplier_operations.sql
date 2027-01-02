-- ALLSPORT TOURS supplier operations extension.
-- PostgreSQL 15+; apply only through the IZAKHONO migration runner.
-- This migration does not provision users, grant supplier access or activate commercial relationships.
BEGIN;

ALTER TABLE suppliers ADD COLUMN lifecycle_change_reason text;

CREATE TABLE supplier_contacts (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  contact_name text NOT NULL,
  email_normalized text,
  phone_e164 text,
  job_title text,
  contact_scope text NOT NULL DEFAULT 'GENERAL'
    CHECK (contact_scope IN ('GENERAL','SALES','GROUPS','TICKETING','FINANCE','OPERATIONS','LEGAL','SAFETY')),
  authorised_signatory boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email_normalized IS NOT NULL OR phone_e164 IS NOT NULL)
);

CREATE TABLE supplier_service_coverage (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  country_code char(2) REFERENCES countries(country_code),
  destination_id uuid REFERENCES destinations(id),
  service_category text NOT NULL,
  coverage_notes text,
  valid_from date,
  valid_until date,
  verified_by uuid REFERENCES app_principals(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (country_code IS NOT NULL OR destination_id IS NOT NULL),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);

CREATE TABLE supplier_approvals (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  service_scope text NOT NULL,
  territory_country_code char(2) REFERENCES countries(country_code),
  approval_state text NOT NULL DEFAULT 'PENDING'
    CHECK (approval_state IN ('PENDING','APPROVED','REVOKED','EXPIRED')),
  evidence_reference text NOT NULL,
  approved_by uuid REFERENCES app_principals(id),
  approved_at timestamptz,
  valid_from date,
  valid_until date,
  restrictions text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from),
  CHECK (approval_state <> 'APPROVED' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE supplier_rate_cards (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  service_code text NOT NULL,
  service_description text NOT NULL,
  rate_basis text NOT NULL CHECK (rate_basis IN (
    'PER_PERSON','PER_ROOM_NIGHT','PER_VEHICLE','PER_GROUP','PER_TICKET','PER_CABIN','FIXED_FEE','OTHER'
  )),
  currency_code char(3) NOT NULL,
  unit_rate numeric(18,2) NOT NULL CHECK (unit_rate >= 0),
  minimum_quantity integer NOT NULL DEFAULT 1 CHECK (minimum_quantity > 0),
  maximum_quantity integer CHECK (maximum_quantity IS NULL OR maximum_quantity >= minimum_quantity),
  commission_percent numeric(7,4) CHECK (commission_percent IS NULL OR commission_percent BETWEEN 0 AND 100),
  rate_state text NOT NULL DEFAULT 'DRAFT'
    CHECK (rate_state IN ('DRAFT','SUBMITTED','VERIFIED','EXPIRED','WITHDRAWN')),
  valid_from date,
  valid_until date,
  blackout_dates jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(blackout_dates) = 'array'),
  cancellation_terms text,
  written_terms_reference text,
  reviewed_by uuid REFERENCES app_principals(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from),
  CHECK (rate_state <> 'VERIFIED' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND written_terms_reference IS NOT NULL))
);

CREATE TABLE supplier_availability (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  rate_card_id uuid REFERENCES supplier_rate_cards(id) ON DELETE SET NULL,
  service_code text NOT NULL,
  available_from date NOT NULL,
  available_until date NOT NULL,
  capacity integer CHECK (capacity IS NULL OR capacity >= 0),
  availability_state text NOT NULL DEFAULT 'UNCONFIRMED'
    CHECK (availability_state IN ('UNCONFIRMED','AVAILABLE','LIMITED','UNAVAILABLE','ON_REQUEST','EXPIRED')),
  supplier_reference text,
  checked_at timestamptz NOT NULL,
  checked_by uuid REFERENCES app_principals(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (available_until >= available_from)
);

CREATE TABLE supplier_quote_requests (
  id uuid PRIMARY KEY,
  request_reference text NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  enquiry_id uuid REFERENCES customer_enquiries(id),
  package_id uuid REFERENCES travel_packages(id),
  requested_by uuid NOT NULL REFERENCES app_principals(id),
  service_scope text NOT NULL,
  travel_start date,
  travel_end date,
  party_size integer CHECK (party_size IS NULL OR party_size > 0),
  requested_currency char(3) NOT NULL,
  response_deadline timestamptz,
  request_state text NOT NULL DEFAULT 'DRAFT'
    CHECK (request_state IN ('DRAFT','SENT','RESPONDED','UNDER_REVIEW','ACCEPTED','DECLINED','EXPIRED','CANCELLED')),
  non_sensitive_requirements jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(non_sensitive_requirements) = 'object'),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (travel_end IS NULL OR travel_start IS NULL OR travel_end >= travel_start)
);

CREATE TABLE supplier_quote_responses (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES supplier_quote_requests(id) ON DELETE CASCADE,
  response_version integer NOT NULL CHECK (response_version > 0),
  supplier_quote_reference text,
  response_currency char(3) NOT NULL,
  response_state text NOT NULL DEFAULT 'SUBMITTED'
    CHECK (response_state IN ('SUBMITTED','UNDER_REVIEW','ACCEPTED','DECLINED','EXPIRED','WITHDRAWN')),
  availability_state text NOT NULL
    CHECK (availability_state IN ('AVAILABLE','LIMITED','ON_REQUEST','UNAVAILABLE')),
  valid_until timestamptz,
  cancellation_terms text,
  payment_terms text,
  submitted_by_contact_id uuid REFERENCES supplier_contacts(id),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES app_principals(id),
  reviewed_at timestamptz,
  UNIQUE (request_id, response_version),
  CHECK (response_state <> 'ACCEPTED' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE TABLE supplier_quote_response_lines (
  id uuid PRIMARY KEY,
  response_id uuid NOT NULL REFERENCES supplier_quote_responses(id) ON DELETE CASCADE,
  service_code text NOT NULL,
  description text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_rate numeric(18,2) NOT NULL CHECK (unit_rate >= 0),
  line_total numeric(18,2) NOT NULL CHECK (line_total >= 0),
  currency_code char(3) NOT NULL,
  tax_included boolean NOT NULL DEFAULT false,
  mandatory_extra boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (line_total = round(unit_rate * quantity, 2))
);

CREATE TABLE supplier_lifecycle_events (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  previous_state text,
  new_state text NOT NULL,
  changed_by uuid REFERENCES app_principals(id),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION allsport_supplier_initial_state() RETURNS trigger
LANGUAGE plpgsql AS $supplier_guard$
BEGIN
  IF NEW.lifecycle_state <> 'PROSPECT' THEN
    RAISE EXCEPTION 'New suppliers must enter through the PROSPECT state'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$supplier_guard$;

CREATE TRIGGER suppliers_initial_state_guard
BEFORE INSERT ON suppliers
FOR EACH ROW EXECUTE FUNCTION allsport_supplier_initial_state();

CREATE FUNCTION allsport_validate_supplier_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  transition_allowed boolean := false;
BEGIN
  IF NEW.lifecycle_state = OLD.lifecycle_state THEN
    RETURN NEW;
  END IF;

  IF NEW.lifecycle_change_reason IS NULL OR length(trim(NEW.lifecycle_change_reason)) = 0 THEN
    RAISE EXCEPTION 'Supplier lifecycle changes require a recorded reason' USING ERRCODE = 'check_violation';
  END IF;

  transition_allowed := CASE OLD.lifecycle_state
    WHEN 'PROSPECT' THEN NEW.lifecycle_state IN ('CONTACTED','REJECTED')
    WHEN 'CONTACTED' THEN NEW.lifecycle_state IN ('RESPONDED','DOCUMENTS_REQUESTED','REJECTED')
    WHEN 'RESPONDED' THEN NEW.lifecycle_state IN ('DOCUMENTS_REQUESTED','UNDER_REVIEW','REJECTED')
    WHEN 'DOCUMENTS_REQUESTED' THEN NEW.lifecycle_state IN ('RESPONDED','UNDER_REVIEW','REJECTED')
    WHEN 'UNDER_REVIEW' THEN NEW.lifecycle_state IN ('DOCUMENTS_REQUESTED','VERIFIED','REJECTED')
    WHEN 'VERIFIED' THEN NEW.lifecycle_state IN ('APPROVED','SUSPENDED','REJECTED','EXPIRED')
    WHEN 'APPROVED' THEN NEW.lifecycle_state IN ('ACTIVE','SUSPENDED','EXPIRED')
    WHEN 'ACTIVE' THEN NEW.lifecycle_state IN ('PERFORMANCE_MONITORING','SUSPENDED','EXPIRED')
    WHEN 'PERFORMANCE_MONITORING' THEN NEW.lifecycle_state IN ('ACTIVE','SUSPENDED','EXPIRED')
    WHEN 'SUSPENDED' THEN NEW.lifecycle_state IN ('UNDER_REVIEW','REJECTED','EXPIRED')
    WHEN 'EXPIRED' THEN NEW.lifecycle_state IN ('DOCUMENTS_REQUESTED','UNDER_REVIEW','REJECTED')
    ELSE false
  END;

  IF NOT transition_allowed THEN
    RAISE EXCEPTION 'Invalid supplier lifecycle transition: % -> %',
      OLD.lifecycle_state, NEW.lifecycle_state USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.lifecycle_state = 'VERIFIED' AND NOT EXISTS (
    SELECT 1 FROM supplier_evidence e
    WHERE e.supplier_id = NEW.id
      AND e.review_state = 'accepted'
      AND (e.expires_at IS NULL OR e.expires_at >= CURRENT_DATE)
  ) THEN
    RAISE EXCEPTION 'Supplier cannot be VERIFIED without accepted, current evidence'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.lifecycle_state IN ('APPROVED','ACTIVE','PERFORMANCE_MONITORING') AND NOT EXISTS (
    SELECT 1 FROM supplier_approvals a
    WHERE a.supplier_id = NEW.id
      AND a.approval_state = 'APPROVED'
      AND (a.valid_from IS NULL OR a.valid_from <= CURRENT_DATE)
      AND (a.valid_until IS NULL OR a.valid_until >= CURRENT_DATE)
  ) THEN
    RAISE EXCEPTION 'Supplier requires a current scoped owner approval'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER suppliers_lifecycle_guard
BEFORE UPDATE OF lifecycle_state ON suppliers
FOR EACH ROW EXECUTE FUNCTION allsport_validate_supplier_transition();

CREATE FUNCTION allsport_record_supplier_lifecycle() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.lifecycle_state IS DISTINCT FROM OLD.lifecycle_state THEN
    INSERT INTO supplier_lifecycle_events (
      id, supplier_id, previous_state, new_state, reason
    ) VALUES (
      gen_random_uuid(), NEW.id, OLD.lifecycle_state, NEW.lifecycle_state,
      NEW.lifecycle_change_reason
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER suppliers_lifecycle_history
AFTER UPDATE OF lifecycle_state ON suppliers
FOR EACH ROW EXECUTE FUNCTION allsport_record_supplier_lifecycle();


CREATE FUNCTION allsport_validate_supplier_approval() RETURNS trigger
LANGUAGE plpgsql AS $supplier_guard$
BEGIN
  IF NEW.approval_state = 'APPROVED' AND NOT EXISTS (
    SELECT 1 FROM principal_roles pr
    JOIN app_roles r ON r.id = pr.role_id AND r.role_key = 'OWNER'
    WHERE pr.principal_id = NEW.approved_by
  ) THEN
    RAISE EXCEPTION 'Supplier appointment approval must be granted by an OWNER principal'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$supplier_guard$;

CREATE TRIGGER supplier_approval_owner_guard
BEFORE INSERT OR UPDATE OF approval_state, approved_by ON supplier_approvals
FOR EACH ROW EXECUTE FUNCTION allsport_validate_supplier_approval();

CREATE FUNCTION allsport_validate_supplier_evidence_review() RETURNS trigger
LANGUAGE plpgsql AS $supplier_guard$
BEGIN
  IF NEW.review_state IN ('accepted','rejected') THEN
    IF NEW.reviewed_by IS NULL OR NEW.reviewed_at IS NULL THEN
      RAISE EXCEPTION 'Supplier evidence decisions require a reviewer and timestamp'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM principal_roles pr
      JOIN app_roles r ON r.id = pr.role_id AND r.role_key IN ('OWNER','SUPPLIER_REVIEWER')
      WHERE pr.principal_id = NEW.reviewed_by
    ) THEN
      RAISE EXCEPTION 'Supplier evidence decision requires OWNER or SUPPLIER_REVIEWER role'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$supplier_guard$;

CREATE TRIGGER supplier_evidence_review_guard
BEFORE INSERT OR UPDATE OF review_state, reviewed_by, reviewed_at ON supplier_evidence
FOR EACH ROW EXECUTE FUNCTION allsport_validate_supplier_evidence_review();

CREATE INDEX idx_supplier_contacts_supplier ON supplier_contacts (supplier_id, active);
CREATE INDEX idx_supplier_coverage_scope ON supplier_service_coverage (supplier_id, country_code, destination_id);
CREATE INDEX idx_supplier_approvals_validity ON supplier_approvals (supplier_id, approval_state, valid_until);
CREATE INDEX idx_supplier_rates_validity ON supplier_rate_cards (supplier_id, rate_state, valid_until);
CREATE INDEX idx_supplier_availability_dates ON supplier_availability (supplier_id, available_from, available_until);
CREATE INDEX idx_supplier_quote_requests_queue ON supplier_quote_requests (supplier_id, request_state, response_deadline);
CREATE INDEX idx_supplier_quote_responses_request ON supplier_quote_responses (request_id, response_version DESC);
CREATE INDEX idx_supplier_lifecycle_events_supplier ON supplier_lifecycle_events (supplier_id, created_at DESC);

COMMIT;
