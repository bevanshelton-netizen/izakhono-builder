-- ALLSPORT TOURS customer and group travel extension.
-- PostgreSQL 15+; apply only through the IZAKHONO migration runner.
-- No customer portal, payment collection or credit facility is activated by this migration.
BEGIN;

ALTER TABLE payment_transactions
  ADD COLUMN payer_principal_id uuid REFERENCES app_principals(id);

CREATE UNIQUE INDEX idx_contribution_payment_transaction_unique
  ON contribution_ledger (payment_transaction_id, entry_type) WHERE payment_transaction_id IS NOT NULL;


CREATE FUNCTION allsport_validate_group_contribution() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  payment_row payment_transactions%ROWTYPE;
BEGIN
  IF NEW.entry_type IN ('RECEIVED','REFUNDED') THEN
    IF NEW.payment_transaction_id IS NULL THEN
      RAISE EXCEPTION 'Received and refunded contributions require a payment transaction reference'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT * INTO payment_row FROM payment_transactions WHERE id = NEW.payment_transaction_id;
    IF payment_row.group_id IS DISTINCT FROM NEW.group_id
      OR payment_row.currency_code <> NEW.currency_code
      OR payment_row.payer_principal_id IS NULL THEN
      RAISE EXCEPTION 'Contribution must match its group, currency and identified payer'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.entry_type = 'RECEIVED' AND (
      payment_row.transaction_state <> 'SUCCEEDED'
      OR NEW.amount <> payment_row.amount
      OR NOT EXISTS (
        SELECT 1 FROM trip_group_members gm
        WHERE gm.group_id = NEW.group_id
          AND gm.principal_id = payment_row.payer_principal_id
          AND gm.member_name = NEW.member_name
          AND gm.member_state = 'JOINED'
      )
    ) THEN
      RAISE EXCEPTION 'Received contribution requires a succeeded payment attributed to the joined member'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.entry_type = 'REFUNDED' AND payment_row.transaction_state <> 'REFUNDED' THEN
      RAISE EXCEPTION 'Refunded contribution requires a refunded payment transaction'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.payment_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'Expected and adjustment entries must not masquerade as payment transactions'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER group_contribution_payment_guard
BEFORE INSERT OR UPDATE ON contribution_ledger
FOR EACH ROW EXECUTE FUNCTION allsport_validate_group_contribution();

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

CREATE FUNCTION allsport_protect_customer_consent_history() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
BEGIN
  RAISE EXCEPTION 'Customer consent history is append-only; record a new consent event instead'
    USING ERRCODE = 'check_violation';
END;
$group_guard$;

CREATE TRIGGER customer_consents_append_only
BEFORE UPDATE OR DELETE ON customer_consents
FOR EACH ROW EXECUTE FUNCTION allsport_protect_customer_consent_history();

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
  token_sha256 char(64) NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}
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


CREATE FUNCTION allsport_group_invitation_initial_state() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
BEGIN
  IF NEW.invitation_state <> 'PENDING' THEN
    RAISE EXCEPTION 'New group invitations must enter through PENDING'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER group_invitation_initial_state_guard
BEFORE INSERT ON group_invitations
FOR EACH ROW EXECUTE FUNCTION allsport_group_invitation_initial_state();

CREATE FUNCTION allsport_validate_group_invitation_acceptance() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  invitee_email text;
  principal_state text;
  sharing_consent text;
BEGIN
  IF OLD.invitation_state = 'ACCEPTED' AND (
    NEW.accepted_by IS DISTINCT FROM OLD.accepted_by OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
  ) THEN
    RAISE EXCEPTION 'Accepted group invitation identity is immutable'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.invitation_state = 'ACCEPTED' AND OLD.invitation_state <> 'ACCEPTED' THEN
    IF OLD.invitation_state NOT IN ('PENDING','SENT') OR OLD.expires_at <= now() THEN
      RAISE EXCEPTION 'Group invitation is not open or has expired'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT email_normalized, status INTO invitee_email, principal_state
    FROM app_principals WHERE id = NEW.accepted_by;
    IF invitee_email IS NULL OR lower(invitee_email) <> NEW.invited_email_normalized OR principal_state <> 'active' THEN
      RAISE EXCEPTION 'Group invitation must be accepted by the active principal matching the invited email'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT consent_state INTO sharing_consent
    FROM customer_consents
    WHERE principal_id = NEW.accepted_by AND purpose_key = 'GROUP_SHARING'
    ORDER BY recorded_at DESC LIMIT 1;
    IF sharing_consent IS DISTINCT FROM 'GRANTED' THEN
      RAISE EXCEPTION 'Group invitation acceptance requires current group-sharing consent'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER group_invitation_acceptance_guard
BEFORE UPDATE OF invitation_state, accepted_by, accepted_at ON group_invitations
FOR EACH ROW EXECUTE FUNCTION allsport_validate_group_invitation_acceptance();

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
  CHECK ((booking_id IS NOT NULL) <> (group_id IS NOT NULL)),
  CHECK (supplier_due_at IS NULL OR supplier_due_at >= due_at),
  CHECK (schedule_state <> 'PARTIALLY_FUNDED' OR (funded_amount > 0 AND funded_amount < amount)),
  CHECK (schedule_state NOT IN ('FUNDED','PAID_TO_SUPPLIER') OR funded_amount = amount),
  CHECK (schedule_state <> 'PAID_TO_SUPPLIER' OR (supplier_settlement_reference IS NOT NULL AND supplier_paid_at IS NOT NULL))
);

CREATE UNIQUE INDEX idx_schedule_group_milestone
  ON travel_payment_schedules (group_id, milestone_key) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX idx_schedule_booking_milestone
  ON travel_payment_schedules (booking_id, milestone_key) WHERE booking_id IS NOT NULL;


CREATE TABLE travel_schedule_funding (
  id uuid PRIMARY KEY,
  schedule_id uuid NOT NULL REFERENCES travel_payment_schedules(id) ON DELETE RESTRICT,
  payment_transaction_id uuid NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  currency_code char(3) NOT NULL,
  funding_state text NOT NULL DEFAULT 'SETTLED' CHECK (funding_state IN ('SETTLED','REVERSED')),
  recorded_by uuid REFERENCES app_principals(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, payment_transaction_id)
);

CREATE FUNCTION allsport_guard_travel_payment_schedule() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  ledger_total numeric(18,2);
BEGIN
  SELECT COALESCE(sum(amount),0) INTO ledger_total
  FROM travel_schedule_funding
  WHERE schedule_id = NEW.id AND funding_state = 'SETTLED';

  IF NEW.funded_amount <> ledger_total THEN
    RAISE EXCEPTION 'Schedule funded amount must equal verified funding ledger total'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.schedule_state IN ('FUNDED','PAID_TO_SUPPLIER') AND NEW.funded_amount <> NEW.amount THEN
    RAISE EXCEPTION 'A schedule cannot be funded or paid to supplier before it is fully funded'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.schedule_state = 'PARTIALLY_FUNDED' AND NOT (NEW.funded_amount > 0 AND NEW.funded_amount < NEW.amount) THEN
    RAISE EXCEPTION 'PARTIALLY_FUNDED requires a positive balance below the schedule total'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER travel_payment_schedule_funding_guard
BEFORE INSERT OR UPDATE OF funded_amount, schedule_state ON travel_payment_schedules
FOR EACH ROW EXECUTE FUNCTION allsport_guard_travel_payment_schedule();

CREATE FUNCTION allsport_validate_schedule_funding() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  schedule_row travel_payment_schedules%ROWTYPE;
  payment_row payment_transactions%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Funding ledger rows cannot be deleted; reverse them with an audited state change'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO schedule_row FROM travel_payment_schedules WHERE id = NEW.schedule_id;
  SELECT * INTO payment_row FROM payment_transactions WHERE id = NEW.payment_transaction_id;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.schedule_id IS DISTINCT FROM OLD.schedule_id
      OR NEW.payment_transaction_id IS DISTINCT FROM OLD.payment_transaction_id
      OR NEW.amount IS DISTINCT FROM OLD.amount
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR OLD.funding_state = 'REVERSED' THEN
      RAISE EXCEPTION 'Funding ledger identity and amount are immutable; only SETTLED to REVERSED is permitted'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.funding_state = 'SETTLED' THEN
    IF payment_row.transaction_state <> 'SUCCEEDED'
      OR payment_row.currency_code <> schedule_row.currency_code
      OR NEW.currency_code <> schedule_row.currency_code
      OR NEW.amount > payment_row.amount
      OR payment_row.payer_principal_id IS NULL
      OR (schedule_row.group_id IS NOT NULL AND (
        payment_row.group_id IS DISTINCT FROM schedule_row.group_id
        OR NOT EXISTS (
          SELECT 1 FROM contribution_ledger cl
          WHERE cl.payment_transaction_id = payment_row.id
            AND cl.group_id = schedule_row.group_id
            AND cl.entry_type = 'RECEIVED'
            AND cl.currency_code = schedule_row.currency_code
            AND cl.amount >= NEW.amount
        )
        OR NOT EXISTS (
          SELECT 1 FROM trip_group_members gm
          WHERE gm.group_id = schedule_row.group_id
            AND gm.principal_id = payment_row.payer_principal_id
            AND gm.member_state = 'JOINED'
        )
      ))
      OR (schedule_row.booking_id IS NOT NULL AND (
        payment_row.booking_id IS DISTINCT FROM schedule_row.booking_id
        OR NOT EXISTS (
          SELECT 1 FROM bookings b
          JOIN customer_enquiries e ON e.id = b.enquiry_id
          WHERE b.id = schedule_row.booking_id AND e.principal_id = payment_row.payer_principal_id
        )
      )) THEN
      RAISE EXCEPTION 'Schedule funding requires a matching succeeded payment transaction'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER travel_schedule_funding_validate
BEFORE INSERT OR UPDATE ON travel_schedule_funding
FOR EACH ROW EXECUTE FUNCTION allsport_validate_schedule_funding();

CREATE FUNCTION allsport_recalculate_schedule_funding() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  affected_schedule uuid;
  settled_total numeric(18,2);
  schedule_total numeric(18,2);
BEGIN
  affected_schedule := CASE WHEN TG_OP = 'DELETE' THEN OLD.schedule_id ELSE NEW.schedule_id END;
  SELECT COALESCE(sum(amount),0) INTO settled_total
  FROM travel_schedule_funding
  WHERE schedule_id = affected_schedule AND funding_state = 'SETTLED';
  SELECT amount INTO schedule_total FROM travel_payment_schedules WHERE id = affected_schedule;

  UPDATE travel_payment_schedules
  SET funded_amount = settled_total,
      schedule_state = CASE
        WHEN settled_total = schedule_total THEN 'FUNDED'
        WHEN settled_total > 0 THEN 'PARTIALLY_FUNDED'
        ELSE CASE WHEN schedule_state IN ('FUNDED','PARTIALLY_FUNDED') THEN 'DUE' ELSE schedule_state END
      END
  WHERE id = affected_schedule;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$group_guard$;

CREATE TRIGGER travel_schedule_funding_recalculate
AFTER INSERT OR UPDATE OF funding_state OR DELETE ON travel_schedule_funding
FOR EACH ROW EXECUTE FUNCTION allsport_recalculate_schedule_funding();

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

CREATE INDEX idx_schedule_funding_schedule ON travel_schedule_funding (schedule_id, recorded_at);
CREATE INDEX idx_customer_consents_principal ON customer_consents (principal_id, purpose_key, recorded_at DESC);
CREATE INDEX idx_traveller_checklist_booking ON traveller_checklist_items (booking_id, item_state, due_at);
CREATE INDEX idx_group_invitations_queue ON group_invitations (group_id, invitation_state, expires_at);
CREATE INDEX idx_payment_schedule_group_due ON travel_payment_schedules (group_id, due_at) WHERE group_id IS NOT NULL;
CREATE INDEX idx_payment_schedule_booking_due ON travel_payment_schedules (booking_id, due_at) WHERE booking_id IS NOT NULL;
CREATE INDEX idx_support_cases_queue ON customer_support_cases (case_state, severity, updated_at DESC);
CREATE INDEX idx_support_messages_case ON customer_support_messages (case_id, created_at);
CREATE INDEX idx_fulfilment_tasks_queue ON booking_fulfilment_tasks (task_state, due_at);

COMMIT;
),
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


CREATE FUNCTION allsport_group_invitation_initial_state() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
BEGIN
  IF NEW.invitation_state <> 'PENDING' THEN
    RAISE EXCEPTION 'New group invitations must enter through PENDING'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER group_invitation_initial_state_guard
BEFORE INSERT ON group_invitations
FOR EACH ROW EXECUTE FUNCTION allsport_group_invitation_initial_state();

CREATE FUNCTION allsport_validate_group_invitation_acceptance() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  invitee_email text;
  principal_state text;
  sharing_consent text;
BEGIN
  IF OLD.invitation_state = 'ACCEPTED' AND (
    NEW.accepted_by IS DISTINCT FROM OLD.accepted_by OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
  ) THEN
    RAISE EXCEPTION 'Accepted group invitation identity is immutable'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.invitation_state = 'ACCEPTED' AND OLD.invitation_state <> 'ACCEPTED' THEN
    IF OLD.invitation_state NOT IN ('PENDING','SENT') OR OLD.expires_at <= now() THEN
      RAISE EXCEPTION 'Group invitation is not open or has expired'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT email_normalized, status INTO invitee_email, principal_state
    FROM app_principals WHERE id = NEW.accepted_by;
    IF invitee_email IS NULL OR lower(invitee_email) <> NEW.invited_email_normalized OR principal_state <> 'active' THEN
      RAISE EXCEPTION 'Group invitation must be accepted by the active principal matching the invited email'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT consent_state INTO sharing_consent
    FROM customer_consents
    WHERE principal_id = NEW.accepted_by AND purpose_key = 'GROUP_SHARING'
    ORDER BY recorded_at DESC LIMIT 1;
    IF sharing_consent IS DISTINCT FROM 'GRANTED' THEN
      RAISE EXCEPTION 'Group invitation acceptance requires current group-sharing consent'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER group_invitation_acceptance_guard
BEFORE UPDATE OF invitation_state, accepted_by, accepted_at ON group_invitations
FOR EACH ROW EXECUTE FUNCTION allsport_validate_group_invitation_acceptance();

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
  CHECK ((booking_id IS NOT NULL) <> (group_id IS NOT NULL)),
  CHECK (supplier_due_at IS NULL OR supplier_due_at >= due_at),
  CHECK (schedule_state <> 'PARTIALLY_FUNDED' OR (funded_amount > 0 AND funded_amount < amount)),
  CHECK (schedule_state NOT IN ('FUNDED','PAID_TO_SUPPLIER') OR funded_amount = amount),
  CHECK (schedule_state <> 'PAID_TO_SUPPLIER' OR (supplier_settlement_reference IS NOT NULL AND supplier_paid_at IS NOT NULL))
);

CREATE UNIQUE INDEX idx_schedule_group_milestone
  ON travel_payment_schedules (group_id, milestone_key) WHERE group_id IS NOT NULL;
CREATE UNIQUE INDEX idx_schedule_booking_milestone
  ON travel_payment_schedules (booking_id, milestone_key) WHERE booking_id IS NOT NULL;


CREATE TABLE travel_schedule_funding (
  id uuid PRIMARY KEY,
  schedule_id uuid NOT NULL REFERENCES travel_payment_schedules(id) ON DELETE RESTRICT,
  payment_transaction_id uuid NOT NULL UNIQUE REFERENCES payment_transactions(id) ON DELETE RESTRICT,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  currency_code char(3) NOT NULL,
  funding_state text NOT NULL DEFAULT 'SETTLED' CHECK (funding_state IN ('SETTLED','REVERSED')),
  recorded_by uuid REFERENCES app_principals(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, payment_transaction_id)
);

CREATE FUNCTION allsport_guard_travel_payment_schedule() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  ledger_total numeric(18,2);
BEGIN
  SELECT COALESCE(sum(amount),0) INTO ledger_total
  FROM travel_schedule_funding
  WHERE schedule_id = NEW.id AND funding_state = 'SETTLED';

  IF NEW.funded_amount <> ledger_total THEN
    RAISE EXCEPTION 'Schedule funded amount must equal verified funding ledger total'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.schedule_state IN ('FUNDED','PAID_TO_SUPPLIER') AND NEW.funded_amount <> NEW.amount THEN
    RAISE EXCEPTION 'A schedule cannot be funded or paid to supplier before it is fully funded'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.schedule_state = 'PARTIALLY_FUNDED' AND NOT (NEW.funded_amount > 0 AND NEW.funded_amount < NEW.amount) THEN
    RAISE EXCEPTION 'PARTIALLY_FUNDED requires a positive balance below the schedule total'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER travel_payment_schedule_funding_guard
BEFORE INSERT OR UPDATE OF funded_amount, schedule_state ON travel_payment_schedules
FOR EACH ROW EXECUTE FUNCTION allsport_guard_travel_payment_schedule();

CREATE FUNCTION allsport_validate_schedule_funding() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  schedule_row travel_payment_schedules%ROWTYPE;
  payment_row payment_transactions%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Funding ledger rows cannot be deleted; reverse them with an audited state change'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO schedule_row FROM travel_payment_schedules WHERE id = NEW.schedule_id;
  SELECT * INTO payment_row FROM payment_transactions WHERE id = NEW.payment_transaction_id;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.schedule_id IS DISTINCT FROM OLD.schedule_id
      OR NEW.payment_transaction_id IS DISTINCT FROM OLD.payment_transaction_id
      OR NEW.amount IS DISTINCT FROM OLD.amount
      OR NEW.currency_code IS DISTINCT FROM OLD.currency_code
      OR OLD.funding_state = 'REVERSED' THEN
      RAISE EXCEPTION 'Funding ledger identity and amount are immutable; only SETTLED to REVERSED is permitted'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW.funding_state = 'SETTLED' THEN
    IF payment_row.transaction_state <> 'SUCCEEDED'
      OR payment_row.currency_code <> schedule_row.currency_code
      OR NEW.currency_code <> schedule_row.currency_code
      OR NEW.amount > payment_row.amount
      OR payment_row.payer_principal_id IS NULL
      OR (schedule_row.group_id IS NOT NULL AND (
        payment_row.group_id IS DISTINCT FROM schedule_row.group_id
        OR NOT EXISTS (
          SELECT 1 FROM contribution_ledger cl
          WHERE cl.payment_transaction_id = payment_row.id
            AND cl.group_id = schedule_row.group_id
            AND cl.entry_type = 'RECEIVED'
            AND cl.currency_code = schedule_row.currency_code
            AND cl.amount >= NEW.amount
        )
        OR NOT EXISTS (
          SELECT 1 FROM trip_group_members gm
          WHERE gm.group_id = schedule_row.group_id
            AND gm.principal_id = payment_row.payer_principal_id
            AND gm.member_state = 'JOINED'
        )
      ))
      OR (schedule_row.booking_id IS NOT NULL AND (
        payment_row.booking_id IS DISTINCT FROM schedule_row.booking_id
        OR NOT EXISTS (
          SELECT 1 FROM bookings b
          JOIN customer_enquiries e ON e.id = b.enquiry_id
          WHERE b.id = schedule_row.booking_id AND e.principal_id = payment_row.payer_principal_id
        )
      )) THEN
      RAISE EXCEPTION 'Schedule funding requires a matching succeeded payment transaction'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$group_guard$;

CREATE TRIGGER travel_schedule_funding_validate
BEFORE INSERT OR UPDATE ON travel_schedule_funding
FOR EACH ROW EXECUTE FUNCTION allsport_validate_schedule_funding();

CREATE FUNCTION allsport_recalculate_schedule_funding() RETURNS trigger
LANGUAGE plpgsql AS $group_guard$
DECLARE
  affected_schedule uuid;
  settled_total numeric(18,2);
  schedule_total numeric(18,2);
BEGIN
  affected_schedule := CASE WHEN TG_OP = 'DELETE' THEN OLD.schedule_id ELSE NEW.schedule_id END;
  SELECT COALESCE(sum(amount),0) INTO settled_total
  FROM travel_schedule_funding
  WHERE schedule_id = affected_schedule AND funding_state = 'SETTLED';
  SELECT amount INTO schedule_total FROM travel_payment_schedules WHERE id = affected_schedule;

  UPDATE travel_payment_schedules
  SET funded_amount = settled_total,
      schedule_state = CASE
        WHEN settled_total = schedule_total THEN 'FUNDED'
        WHEN settled_total > 0 THEN 'PARTIALLY_FUNDED'
        ELSE CASE WHEN schedule_state IN ('FUNDED','PARTIALLY_FUNDED') THEN 'DUE' ELSE schedule_state END
      END
  WHERE id = affected_schedule;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$group_guard$;

CREATE TRIGGER travel_schedule_funding_recalculate
AFTER INSERT OR UPDATE OF funding_state OR DELETE ON travel_schedule_funding
FOR EACH ROW EXECUTE FUNCTION allsport_recalculate_schedule_funding();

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

CREATE INDEX idx_schedule_funding_schedule ON travel_schedule_funding (schedule_id, recorded_at);
CREATE INDEX idx_customer_consents_principal ON customer_consents (principal_id, purpose_key, recorded_at DESC);
CREATE INDEX idx_traveller_checklist_booking ON traveller_checklist_items (booking_id, item_state, due_at);
CREATE INDEX idx_group_invitations_queue ON group_invitations (group_id, invitation_state, expires_at);
CREATE INDEX idx_payment_schedule_group_due ON travel_payment_schedules (group_id, due_at) WHERE group_id IS NOT NULL;
CREATE INDEX idx_payment_schedule_booking_due ON travel_payment_schedules (booking_id, due_at) WHERE booking_id IS NOT NULL;
CREATE INDEX idx_support_cases_queue ON customer_support_cases (case_state, severity, updated_at DESC);
CREATE INDEX idx_support_messages_case ON customer_support_messages (case_id, created_at);
CREATE INDEX idx_fulfilment_tasks_queue ON booking_fulfilment_tasks (task_state, due_at);

COMMIT;
