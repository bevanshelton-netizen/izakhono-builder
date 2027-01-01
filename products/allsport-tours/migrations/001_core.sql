-- ALLSPORT TOURS core schema
-- PostgreSQL 15+; apply only through the IZAKHONO migration runner.
-- Identity credentials remain in FORTRESS/GUARDIAN. This schema stores external subject IDs only.
-- Traveller files are encrypted objects in private IZAKHONO storage; this schema stores metadata only.
BEGIN;

CREATE TABLE app_principals (
  id uuid PRIMARY KEY,
  fortress_subject_id text NOT NULL UNIQUE,
  display_name text NOT NULL,
  email_normalized text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_roles (
  id uuid PRIMARY KEY,
  role_key text NOT NULL UNIQUE CHECK (role_key IN (
    'OWNER','OPERATIONS_ADMIN','TRAVEL_CONSULTANT','SUPPLIER_REVIEWER',
    'FINANCE','CUSTOMER_SUPPORT','SAFETY_OFFICER','CONTENT_EDITOR',
    'SUPPLIER_USER','CUSTOMER','GROUP_ORGANISER'
  )),
  description text NOT NULL
);


INSERT INTO app_roles (id, role_key, description) VALUES
  ('10000000-0000-4000-8000-000000000001','OWNER','Portfolio owner with final commercial and release authority'),
  ('10000000-0000-4000-8000-000000000002','OPERATIONS_ADMIN','Manages operational workflows and approved configuration'),
  ('10000000-0000-4000-8000-000000000003','TRAVEL_CONSULTANT','Qualifies enquiries and prepares customer proposals'),
  ('10000000-0000-4000-8000-000000000004','SUPPLIER_REVIEWER','Reviews supplier evidence and rights documentation'),
  ('10000000-0000-4000-8000-000000000005','FINANCE','Reviews costing, settlements, refunds and reconciliation'),
  ('10000000-0000-4000-8000-000000000006','CUSTOMER_SUPPORT','Handles customer communication and support cases'),
  ('10000000-0000-4000-8000-000000000007','SAFETY_OFFICER','Manages traveller safety and incident escalation'),
  ('10000000-0000-4000-8000-000000000008','CONTENT_EDITOR','Maintains approved public content'),
  ('10000000-0000-4000-8000-000000000009','SUPPLIER_USER','Accesses only the supplier organisation and assigned records'),
  ('10000000-0000-4000-8000-000000000010','CUSTOMER','Accesses own traveller and booking records'),
  ('10000000-0000-4000-8000-000000000011','GROUP_ORGANISER','Manages own group invitations and contribution information');

CREATE TABLE principal_roles (
  principal_id uuid NOT NULL REFERENCES app_principals(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES app_roles(id) ON DELETE RESTRICT,
  granted_by uuid REFERENCES app_principals(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (principal_id, role_id)
);

CREATE TABLE countries (
  country_code char(2) PRIMARY KEY,
  country_name text NOT NULL,
  region_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE destinations (
  id uuid PRIMARY KEY,
  country_code char(2) NOT NULL REFERENCES countries(country_code),
  city_name text NOT NULL,
  region_name text,
  description text,
  publication_state text NOT NULL DEFAULT 'draft' CHECK (publication_state IN ('draft','published','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (country_code, city_name)
);

CREATE TABLE sports (
  id uuid PRIMARY KEY,
  sport_key text NOT NULL UNIQUE,
  sport_name text NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE sporting_events (
  id uuid PRIMARY KEY,
  sport_id uuid NOT NULL REFERENCES sports(id),
  destination_id uuid REFERENCES destinations(id),
  event_name text NOT NULL,
  organiser_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  official_event_url text,
  source_checked_at timestamptz,
  source_reference text,
  verification_state text NOT NULL DEFAULT 'unverified'
    CHECK (verification_state IN ('unverified','verified','withdrawn')),
  publication_state text NOT NULL DEFAULT 'draft'
    CHECK (publication_state IN ('draft','published','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at >= starts_at)
);

CREATE TABLE suppliers (
  id uuid PRIMARY KEY,
  legal_name text NOT NULL,
  trading_name text,
  supplier_type text NOT NULL CHECK (supplier_type IN (
    'AIRLINE','HOTEL','TICKETING','HOSPITALITY','DMC','GROUND_TRANSPORT',
    'CRUISE','PRIVATE_AVIATION','YACHT_CHARTER','ATTRACTION','RESTAURANT','OTHER'
  )),
  country_code char(2) REFERENCES countries(country_code),
  website_url text,
  primary_contact_name text,
  primary_contact_email text,
  lifecycle_state text NOT NULL DEFAULT 'PROSPECT' CHECK (lifecycle_state IN (
    'PROSPECT','CONTACTED','RESPONDED','DOCUMENTS_REQUESTED','UNDER_REVIEW',
    'VERIFIED','APPROVED','ACTIVE','PERFORMANCE_MONITORING','SUSPENDED','REJECTED','EXPIRED'
  )),
  internal_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE supplier_evidence (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  evidence_type text NOT NULL,
  private_object_key text NOT NULL,
  sha256_hex char(64) NOT NULL,
  issued_by text,
  issued_at date,
  expires_at date,
  review_state text NOT NULL DEFAULT 'pending' CHECK (review_state IN ('pending','accepted','rejected','expired')),
  reviewed_by uuid REFERENCES app_principals(id),
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE supplier_terms (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  currency_code char(3) NOT NULL,
  commission_percent numeric(7,4) CHECK (commission_percent BETWEEN 0 AND 100),
  net_rate_terms text,
  rebate_terms text,
  minimum_group_size integer CHECK (minimum_group_size IS NULL OR minimum_group_size > 0),
  payment_terms text,
  cancellation_terms text,
  valid_from date,
  valid_until date,
  written_agreement_object_key text,
  approved_by uuid REFERENCES app_principals(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);

CREATE TABLE ticket_rights (
  id uuid PRIMARY KEY,
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  event_id uuid NOT NULL REFERENCES sporting_events(id),
  rights_scope text NOT NULL CHECK (rights_scope IN ('REFERRAL','RESELL','TRANSFER','PACKAGE_INCLUSION','HOSPITALITY')),
  territory_country_code char(2) REFERENCES countries(country_code),
  written_authority_object_key text NOT NULL,
  valid_from date,
  valid_until date,
  verification_state text NOT NULL DEFAULT 'pending' CHECK (verification_state IN ('pending','verified','rejected','expired')),
  verified_by uuid REFERENCES app_principals(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR valid_from IS NULL OR valid_until >= valid_from)
);

CREATE TABLE travel_packages (
  id uuid PRIMARY KEY,
  package_code text NOT NULL UNIQUE,
  internal_name text NOT NULL,
  public_name text,
  event_id uuid REFERENCES sporting_events(id),
  destination_id uuid REFERENCES destinations(id),
  collection_key text NOT NULL CHECK (collection_key IN ('DISCOVERY','COMFORT','PREMIUM','LUXURY','BESPOKE')),
  publication_state text NOT NULL DEFAULT 'DRAFT' CHECK (publication_state IN (
    'DRAFT','SUPPLIER_QUOTING','VISA_FEASIBILITY','INTEREST_ONLY',
    'READY_FOR_APPROVAL','BOOKABLE','CLOSED'
  )),
  public_description text,
  quote_currency char(3) NOT NULL,
  quote_valid_until timestamptz,
  release_approved_by uuid REFERENCES app_principals(id),
  release_approved_at timestamptz,
  bookable_at timestamptz,
  created_by uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (publication_state <> 'BOOKABLE' OR (release_approved_by IS NOT NULL AND release_approved_at IS NOT NULL AND bookable_at IS NOT NULL))
);

CREATE TABLE package_versions (
  id uuid PRIMARY KEY,
  package_id uuid NOT NULL REFERENCES travel_packages(id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK (version_number > 0),
  snapshot jsonb NOT NULL,
  created_by uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (package_id, version_number)
);

CREATE TABLE package_components (
  id uuid PRIMARY KEY,
  package_id uuid NOT NULL REFERENCES travel_packages(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES suppliers(id),
  component_type text NOT NULL CHECK (component_type IN (
    'TICKET','HOSPITALITY','FLIGHT','HOTEL','TRANSFER','EXPERIENCE',
    'CRUISE','CHARTER','INSURANCE','CONCIERGE','OTHER'
  )),
  description text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  supplier_cost numeric(18,2) CHECK (supplier_cost IS NULL OR supplier_cost >= 0),
  cost_currency char(3),
  customer_price numeric(18,2) CHECK (customer_price IS NULL OR customer_price >= 0),
  customer_currency char(3),
  supplier_quote_reference text,
  availability_checked_at timestamptz,
  confirmation_reference text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE package_release_gates (
  id uuid PRIMARY KEY,
  package_id uuid NOT NULL REFERENCES travel_packages(id) ON DELETE CASCADE,
  gate_key text NOT NULL CHECK (gate_key IN (
    'event_authority','ticket_rights','supplier_availability','travel_components',
    'visa_feasibility','insurance','costing','customer_terms','payment_rails','owner_approval'
  )),
  gate_state text NOT NULL DEFAULT 'pending' CHECK (gate_state IN ('pending','passed','failed','not_applicable')),
  evidence_reference text,
  reviewer_id uuid REFERENCES app_principals(id),
  reviewed_at timestamptz,
  rationale text,
  UNIQUE (package_id, gate_key),
  CHECK (gate_state <> 'not_applicable' OR (rationale IS NOT NULL AND length(trim(rationale)) > 0)),
  CHECK (gate_state <> 'passed' OR (evidence_reference IS NOT NULL AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE FUNCTION allsport_assert_package_bookable() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  required_gate_count integer;
  passed_gate_count integer;
BEGIN
  IF NEW.publication_state = 'BOOKABLE' THEN
    SELECT count(*) INTO required_gate_count
    FROM package_release_gates
    WHERE package_id = NEW.id
      AND gate_key IN ('event_authority','ticket_rights','supplier_availability','travel_components',
        'visa_feasibility','insurance','costing','customer_terms','payment_rails','owner_approval');

    SELECT count(*) INTO passed_gate_count
    FROM package_release_gates
    WHERE package_id = NEW.id
      AND gate_key IN ('event_authority','ticket_rights','supplier_availability','travel_components',
        'visa_feasibility','insurance','costing','customer_terms','payment_rails','owner_approval')
      AND gate_state IN ('passed','not_applicable');

    IF required_gate_count <> 10 OR passed_gate_count <> 10 THEN
      RAISE EXCEPTION 'Package % cannot become BOOKABLE: all ten release gates must be evidenced', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM package_release_gates g
      JOIN principal_roles pr ON pr.principal_id = g.reviewer_id
      JOIN app_roles r ON r.id = pr.role_id AND r.role_key = 'OWNER'
      WHERE g.package_id = NEW.id AND g.gate_key = 'owner_approval' AND g.gate_state = 'passed'
        AND g.reviewer_id = NEW.release_approved_by AND g.reviewed_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Package % cannot become BOOKABLE without recorded owner approval', NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER travel_packages_bookable_gate
BEFORE INSERT OR UPDATE OF publication_state ON travel_packages
FOR EACH ROW EXECUTE FUNCTION allsport_assert_package_bookable();


CREATE FUNCTION allsport_protect_bookable_gates() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target_package_id uuid;
  current_state text;
BEGIN
  target_package_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.package_id ELSE NEW.package_id END;
  SELECT publication_state INTO current_state FROM travel_packages WHERE id = target_package_id;
  IF current_state = 'BOOKABLE' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Release gates for BOOKABLE package % cannot be deleted; withdraw package first', target_package_id
        USING ERRCODE = 'check_violation';
    ELSIF NEW.package_id <> OLD.package_id OR NEW.gate_key <> OLD.gate_key OR
          NEW.gate_state NOT IN ('passed','not_applicable') OR
          NEW.evidence_reference IS NULL OR NEW.reviewer_id IS NULL OR NEW.reviewed_at IS NULL THEN
      RAISE EXCEPTION 'Release gates for BOOKABLE package % cannot be weakened; withdraw package first', target_package_id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

CREATE TRIGGER package_release_gates_protect_bookable
BEFORE UPDATE OR DELETE ON package_release_gates
FOR EACH ROW EXECUTE FUNCTION allsport_protect_bookable_gates();

CREATE TABLE customer_enquiries (
  id uuid PRIMARY KEY,
  enquiry_reference text NOT NULL UNIQUE,
  principal_id uuid REFERENCES app_principals(id),
  contact_name text NOT NULL,
  contact_email text NOT NULL,
  contact_phone text,
  sport_id uuid REFERENCES sports(id),
  event_id uuid REFERENCES sporting_events(id),
  destination_id uuid REFERENCES destinations(id),
  preferred_start date,
  preferred_end date,
  party_size integer CHECK (party_size IS NULL OR party_size > 0),
  collection_preference text CHECK (collection_preference IS NULL OR collection_preference IN ('DISCOVERY','COMFORT','PREMIUM','LUXURY','BESPOKE','UNDECIDED')),
  budget_currency char(3),
  budget_amount numeric(18,2) CHECK (budget_amount IS NULL OR budget_amount >= 0),
  enquiry_state text NOT NULL DEFAULT 'NEW' CHECK (enquiry_state IN (
    'NEW','QUALIFYING','SUPPLIER_RESEARCH','QUOTING','QUOTE_ISSUED',
    'CUSTOMER_ACCEPTED','PAYMENT_PENDING','BOOKING_CONFIRMED','PRE_TRAVEL',
    'IN_TRAVEL','COMPLETED','DECLINED','EXPIRED','CANCELLED'
  )),
  consent_recorded_at timestamptz,
  privacy_notice_version text,
  assigned_to uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (preferred_end IS NULL OR preferred_start IS NULL OR preferred_end >= preferred_start)
);

CREATE TABLE customer_quotes (
  id uuid PRIMARY KEY,
  quote_reference text NOT NULL UNIQUE,
  enquiry_id uuid NOT NULL REFERENCES customer_enquiries(id),
  package_id uuid REFERENCES travel_packages(id),
  version_number integer NOT NULL CHECK (version_number > 0),
  currency_code char(3) NOT NULL,
  supplier_cost_total numeric(18,2) NOT NULL CHECK (supplier_cost_total >= 0),
  tax_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  fee_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (fee_total >= 0),
  fx_buffer numeric(18,2) NOT NULL DEFAULT 0 CHECK (fx_buffer >= 0),
  payment_cost_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (payment_cost_total >= 0),
  contingency_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (contingency_total >= 0),
  customer_total numeric(18,2) NOT NULL CHECK (customer_total >= 0),
  gross_margin_amount numeric(18,2) NOT NULL,
  gross_margin_percent numeric(7,4) NOT NULL,
  quote_state text NOT NULL DEFAULT 'DRAFT' CHECK (quote_state IN ('DRAFT','APPROVED','ISSUED','ACCEPTED','EXPIRED','WITHDRAWN')),
  valid_until timestamptz,
  approved_by uuid REFERENCES app_principals(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enquiry_id, version_number),
  CHECK (quote_state NOT IN ('APPROVED','ISSUED','ACCEPTED') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);

CREATE TABLE quote_lines (
  id uuid PRIMARY KEY,
  quote_id uuid NOT NULL REFERENCES customer_quotes(id) ON DELETE CASCADE,
  description text NOT NULL,
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_cost numeric(18,2) NOT NULL CHECK (unit_cost >= 0),
  line_cost numeric(18,2) NOT NULL CHECK (line_cost >= 0),
  unit_price numeric(18,2) NOT NULL CHECK (unit_price >= 0),
  line_price numeric(18,2) NOT NULL CHECK (line_price >= 0),
  currency_code char(3) NOT NULL,
  supplier_id uuid REFERENCES suppliers(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trip_groups (
  id uuid PRIMARY KEY,
  group_reference text NOT NULL UNIQUE,
  enquiry_id uuid REFERENCES customer_enquiries(id),
  organiser_principal_id uuid REFERENCES app_principals(id),
  group_name text NOT NULL,
  target_size integer CHECK (target_size IS NULL OR target_size > 0),
  group_state text NOT NULL DEFAULT 'FORMING' CHECK (group_state IN ('FORMING','QUOTING','CONFIRMED','TRAVELLING','COMPLETED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trip_group_members (
  group_id uuid NOT NULL REFERENCES trip_groups(id) ON DELETE CASCADE,
  principal_id uuid REFERENCES app_principals(id),
  invited_email text,
  member_name text NOT NULL,
  member_state text NOT NULL DEFAULT 'INVITED' CHECK (member_state IN ('INVITED','JOINED','WITHDRAWN')),
  joined_at timestamptz,
  PRIMARY KEY (group_id, member_name),
  CHECK (principal_id IS NOT NULL OR invited_email IS NOT NULL)
);

CREATE TABLE contribution_ledger (
  id uuid PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES trip_groups(id),
  member_name text NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('EXPECTED','RECEIVED','REFUNDED','ADJUSTMENT')),
  amount numeric(18,2) NOT NULL CHECK (amount >= 0),
  currency_code char(3) NOT NULL,
  payment_transaction_id uuid,
  reference_note text,
  recorded_by uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bookings (
  id uuid PRIMARY KEY,
  booking_reference text NOT NULL UNIQUE,
  enquiry_id uuid NOT NULL REFERENCES customer_enquiries(id),
  quote_id uuid NOT NULL REFERENCES customer_quotes(id),
  package_id uuid REFERENCES travel_packages(id),
  booking_state text NOT NULL DEFAULT 'PENDING' CHECK (booking_state IN (
    'PENDING','CONFIRMED','PRE_TRAVEL','IN_TRAVEL','COMPLETED',
    'CANCELLED','REFUND_PENDING','REFUNDED','DISPUTED'
  )),
  customer_terms_version text NOT NULL,
  accepted_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_transactions (
  id uuid PRIMARY KEY,
  booking_id uuid REFERENCES bookings(id),
  group_id uuid REFERENCES trip_groups(id),
  provider text NOT NULL DEFAULT 'IKHOKHA' CHECK (provider = 'IKHOKHA'),
  provider_transaction_reference text,
  idempotency_key text NOT NULL UNIQUE,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  currency_code char(3) NOT NULL,
  transaction_state text NOT NULL DEFAULT 'PENDING' CHECK (transaction_state IN (
    'PENDING','INITIATED','SUCCEEDED','FAILED','REFUND_PENDING','REFUNDED','RECONCILIATION_REQUIRED'
  )),
  provider_event_reference text UNIQUE,
  initiated_at timestamptz,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (booking_id IS NOT NULL OR group_id IS NOT NULL)
);
-- No PAN, CVV, card credentials, or provider secrets are stored in this table.

ALTER TABLE contribution_ledger
  ADD CONSTRAINT contribution_payment_transaction_fk
  FOREIGN KEY (payment_transaction_id) REFERENCES payment_transactions(id);

CREATE TABLE traveller_profiles (
  id uuid PRIMARY KEY,
  principal_id uuid REFERENCES app_principals(id),
  full_name text NOT NULL,
  date_of_birth date,
  nationality_country_code char(2) REFERENCES countries(country_code),
  accessibility_notes_private text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE traveller_document_refs (
  id uuid PRIMARY KEY,
  traveller_id uuid NOT NULL REFERENCES traveller_profiles(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('PASSPORT','VISA','INSURANCE','CONSENT','OTHER')),
  private_object_key text NOT NULL,
  sha256_hex char(64) NOT NULL,
  encrypted boolean NOT NULL DEFAULT true CHECK (encrypted = true),
  expires_at date,
  retention_until date,
  uploaded_by uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY,
  actor_principal_id uuid REFERENCES app_principals(id),
  action_key text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('SUCCESS','DENIED','FAILED')),
  correlation_id text,
  redacted_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_events_sport_date ON sporting_events (sport_id, starts_at);
CREATE INDEX idx_events_destination ON sporting_events (destination_id, starts_at);
CREATE INDEX idx_supplier_state ON suppliers (lifecycle_state, supplier_type);
CREATE INDEX idx_supplier_evidence_expiry ON supplier_evidence (expires_at, review_state);
CREATE INDEX idx_ticket_rights_event ON ticket_rights (event_id, verification_state);
CREATE INDEX idx_packages_state ON travel_packages (publication_state, updated_at);
CREATE INDEX idx_enquiries_pipeline ON customer_enquiries (enquiry_state, created_at);
CREATE INDEX idx_quotes_enquiry ON customer_quotes (enquiry_id, version_number DESC);
CREATE INDEX idx_bookings_state ON bookings (booking_state, created_at);
CREATE INDEX idx_payments_state ON payment_transactions (transaction_state, created_at);
CREATE INDEX idx_audit_entity ON audit_events (entity_type, entity_id, created_at DESC);

COMMIT;
