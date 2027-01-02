-- ALLSPORT TOURS customer and group travel extension.
-- PostgreSQL 15+; apply only through the IZAKHONO migration runner.
-- No customer portal, payment collection or credit facility is activated by this migration.
BEGIN;

CREATE TABLE customer_consents (
  id uuid PRIMARY KEY,
  principal_id uuid NOT NULL REFERENCES app_principals(id),
  purpose_key text NOT NULL CHECK (purpose_key IN (
    'SERVICE_PROCESSING','TRANSACTIONAL_NOTICES','MARKETING_EMAIL','MARKETING_SMS','GROUP_SHARING','DOCUMENT_PROCESSING'
  )),
  consent_state text NOT NULL CHECK (consent_state IN ('GRANTED','WITHDRAWN')),
  privacy_notice_version text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  capture_source text NOT NULL CHECK (capture_source IN ('PUBLIC_ENQUIRY','CUSTOMER_PORTAL','OPERATIONS_ASSISTED')),
  evidence_reference text,
  CHECK (
    (consent_state = 'GRANTED' AND withdrawn_at IS NULL)
    OR (consent_state = 'WITHDRAWN' AND withdrawn_at IS NOT NULL)
  )
);

CREATE TABLE booking_travellers (
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  traveller_id uuid NOT NULL REFERENCES traveller_profiles(id) ON DELETE RESTRICT,
  relationship_label text,
  added_by uuid REFERENCES app_principals(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, traveller_id)
);

CREATE TABLE traveller_checklist_items (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL,
  traveller_id uuid NOT NULL,
  item_key text NOT NULL CHECK (item_key IN (
    'PASSPORT_VALIDITY','VISA_REQUIREMENT','INSURANCE','TRAVEL_CONSENT',
    'TICKET_DETAILS','ACCESSIBILITY_CONFIRMATION','EMERGENCY_CONTACT','OTHER'
  )),
  item_state text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (item_state IN ('NOT_STARTED','REQUESTED','RECEIVED','UNDER_REVIEW','VERIFIED','NOT_APPLICABLE','EXPIRED')),
  required boolean NOT NULL DEFAULT true,
  due_at date,
  document_ref_id uuid REFERENCES traveller_document_refs(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES app_principals(id),
  verified_at timestamptz,
  notes_private text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (booking_id, traveller_id)
    REFERENCES booking_travellers(booking_id, traveller_id) ON DELETE CASCADE,
  CHECK (item_state <> 'VERIFIED' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL)),
  CHECK (item_state <> 'NOT_APPLICABLE' OR (notes_private IS NOT NULL AND length(trim(notes_private)) > 0))
);

CREATE TABLE group_invitations (
  id uuid PRIMARY KEY,
  group_id uuid NOT NULL REFERENCES trip_groups(id) ON DELETE CASCADE,
  invited_email_normalized text NOT NULL,
  invited_name text,
  token_sha256 char(64) NOT NULL UNIQUE,
  invitation_state text NOT NULL DEFAULT 'PENDING'
    CHECK (invitation_state IN ('PENDING','SENT','ACCEPTED','DECLINED','EXPIRED','REVOKED')),
  expires_at timestamptz NOT NULL,
  invited_by uuid NOT NULL REFERENCES app_principals(id),
  accepted_by uuid REFERENCES app_principals(id),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, invited_email_normalized),
  CHECK (
    (invitation_state = 'ACCEPTED' AND accepted_by IS NOT NULL AND accepted_at IS NOT NULL)
    OR (invitation_state <> 'ACCEPTED' AND accepted_by IS NULL AND accepted_at IS NULL)
  )
);

CREATE TABLE travel_payment_schedules (
  id uuid PRIMARY KEY,
  booking_id uuid REFERENCES bookings(id) ON DELETE CASCADE,
  group_id uuid REFERENCES trip_groups(id) ON DELETE CASCADE,
  milestone_key text NOT NULL,
  description text NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  funded_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (funded_amount >= 0 AND funded_amount <= amount),
  currency_code char(3) NOT NULL,
  due_at timestamptz NOT NULL,
  supplier_due_at timestamptz,
  schedule_state text NOT NULL DEFAULT 'PLANNED'
    CHECK (schedule_state IN ('PLANNED','DUE','PARTIALLY_FUNDED','FUNDED','PAID_TO_SUPPLIER','OVERDUE','CANCELLED','REFUND_PENDING','REFUNDED')),
  supplier_settlement_reference text,
  supplier_paid_at timestamptz,
  created_by uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((booking_id IS NOT NULL)::integer + (group_id IS NOT NULL)::integer = 1),
  CHECK (supplier_due_at IS NULL OR supplier_due_at >= due_at),
  CHECK (schedule_state <> 'PARTIALLY_FUNDED' OR (funded_amount > 0 AND funded_amount < amount)),
  CHECK (schedule_state NOT IN ('FUNDED','PAID_TO_SUPPLIER') OR funded_amount = amount),
  CHECK (schedule_state <> 'PAID_TO_SUPPLIER' OR (supplier_settlement_reference IS NOT NULL AND supplier_paid_at IS NOT NULL))
);

CREATE UNIQUE INDEX idx_schedule_group_milestone
  ON travel_payment_schedules (group_id, milestone_key) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX idx_schedule_booking_milestone
  ON travel_payment_schedules (booking_id, milestone_key) WHERE booking_id IS NOT NULL;

CREATE TABLE customer_support_cases (
  id uuid PRIMARY KEY,
  case_reference text NOT NULL UNIQUE,
  principal_id uuid NOT NULL REFERENCES app_principals(id),
  enquiry_id uuid REFERENCES customer_enquiries(id),
  booking_id uuid REFERENCES bookings(id),
  case_category text NOT NULL CHECK (case_category IN (
    'GENERAL','QUOTE','BOOKING','PAYMENT','REFUND','DOCUMENTS','ACCESSIBILITY','SAFETY','COMPLAINT','OTHER'
  )),
  severity text NOT NULL DEFAULT 'NORMAL' CHECK (severity IN ('LOW','NORMAL','HIGH','URGENT')),
  case_state text NOT NULL DEFAULT 'OPEN'
    CHECK (case_state IN ('OPEN','ASSIGNED','WAITING_CUSTOMER','WAITING_SUPPLIER','ESCALATED','RESOLVED','CLOSED')),
  subject text NOT NULL,
  assigned_to uuid REFERENCES app_principals(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (enquiry_id IS NOT NULL OR booking_id IS NOT NULL)
);

CREATE TABLE customer_support_messages (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES customer_support_cases(id) ON DELETE CASCADE,
  author_principal_id uuid REFERENCES app_principals(id),
  visibility text NOT NULL CHECK (visibility IN ('CUSTOMER_VISIBLE','INTERNAL_ONLY')),
  message_body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE booking_fulfilment_tasks (
  id uuid PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  task_key text NOT NULL,
  task_title text NOT NULL,
  task_state text NOT NULL DEFAULT 'OPEN'
    CHECK (task_state IN ('OPEN','IN_PROGRESS','WAITING_SUPPLIER','WAITING_CUSTOMER','COMPLETED','BLOCKED','CANCELLED')),
  due_at timestamptz,
  assigned_to uuid REFERENCES app_principals(id),
  supplier_id uuid REFERENCES suppliers(id),
  completion_reference text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, task_key),
  CHECK (task_state <> 'COMPLETED' OR (completed_at IS NOT NULL AND completion_reference IS NOT NULL))
);

CREATE INDEX idx_customer_consents_principal ON customer_consents (principal_id, purpose_key, recorded_at DESC);
CREATE INDEX idx_traveller_checklist_booking ON traveller_checklist_items (booking_id, item_state, due_at);
CREATE INDEX idx_group_invitations_queue ON group_invitations (group_id, invitation_state, expires_at);
CREATE INDEX idx_payment_schedule_group_due ON travel_payment_schedules (group_id, due_at) WHERE group_id IS NOT NULL;
CREATE INDEX idx_payment_schedule_booking_due ON travel_payment_schedules (booking_id, due_at) WHERE booking_id IS NOT NULL;
CREATE INDEX idx_support_cases_queue ON customer_support_cases (case_state, severity, updated_at DESC);
CREATE INDEX idx_support_messages_case ON customer_support_messages (case_id, created_at);
CREATE INDEX idx_fulfilment_tasks_queue ON booking_fulfilment_tasks (task_state, due_at);

COMMIT;
