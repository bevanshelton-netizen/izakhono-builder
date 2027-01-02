-- IZAKHONO YOUNG ENTREPRENEURS
-- PostgreSQL programme data model. Source migration only; NOT applied to a database.
-- Adult authentication remains with IZAKHONO FORTRESS. Learners have no platform login.

BEGIN;
CREATE SCHEMA IF NOT EXISTS iye;

CREATE TABLE iye.programmes (
  id uuid PRIMARY KEY,
  tenant_id text NOT NULL,
  name text NOT NULL DEFAULT 'IZAKHONO YOUNG ENTREPRENEURS',
  status text NOT NULL DEFAULT 'pilot' CHECK (status IN ('draft','pilot','active','paused','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE iye.adult_memberships (
  id uuid PRIMARY KEY,
  programme_id uuid NOT NULL REFERENCES iye.programmes(id),
  fortress_principal_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('GUARDIAN','EDUCATOR','FACILITATOR','PROGRAMME_ADMIN')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (programme_id, fortress_principal_id, role)
);

CREATE TABLE iye.learners (
  id uuid PRIMARY KEY,
  programme_id uuid NOT NULL REFERENCES iye.programmes(id),
  display_name text NOT NULL,
  age_band text NOT NULL CHECK (age_band IN ('3-5','6-8','9-12','13-15','16-18','19+')),
  birth_date date,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','paused','withdrawn','completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (birth_date IS NULL OR birth_date <= CURRENT_DATE)
);

CREATE TABLE iye.guardian_links (
  id uuid PRIMARY KEY,
  learner_id uuid NOT NULL REFERENCES iye.learners(id),
  guardian_membership_id uuid NOT NULL REFERENCES iye.adult_memberships(id),
  relationship_label text,
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','rejected','revoked')),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (learner_id, guardian_membership_id)
);

CREATE TABLE iye.consent_records (
  id uuid PRIMARY KEY,
  learner_id uuid NOT NULL REFERENCES iye.learners(id),
  guardian_link_id uuid NOT NULL REFERENCES iye.guardian_links(id),
  consent_type text NOT NULL CHECK (consent_type IN ('programme_participation','data_processing','portfolio_storage','media_publication')),
  policy_version text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('granted','denied','withdrawn')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  evidence_reference text,
  UNIQUE (learner_id, guardian_link_id, consent_type, policy_version, recorded_at)
);

CREATE TABLE iye.modules (
  id text PRIMARY KEY,
  title text NOT NULL,
  sequence_no integer NOT NULL UNIQUE CHECK (sequence_no BETWEEN 1 AND 16),
  active boolean NOT NULL DEFAULT false
);

CREATE TABLE iye.lessons (
  id uuid PRIMARY KEY,
  module_id text NOT NULL REFERENCES iye.modules(id),
  age_band text NOT NULL CHECK (age_band IN ('3-5','6-8','9-12','13-15','16-18','19+')),
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL,
  content jsonb NOT NULL,
  published_at timestamptz,
  UNIQUE (module_id, age_band, version)
);

CREATE TABLE iye.cohorts (
  id uuid PRIMARY KEY,
  programme_id uuid NOT NULL REFERENCES iye.programmes(id),
  name text NOT NULL,
  age_band text NOT NULL CHECK (age_band IN ('3-5','6-8','9-12','13-15','16-18','19+')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','closed'))
);

CREATE TABLE iye.cohort_staff (
  cohort_id uuid NOT NULL REFERENCES iye.cohorts(id),
  adult_membership_id uuid NOT NULL REFERENCES iye.adult_memberships(id),
  PRIMARY KEY (cohort_id, adult_membership_id)
);

CREATE TABLE iye.enrolments (
  id uuid PRIMARY KEY,
  learner_id uuid NOT NULL REFERENCES iye.learners(id),
  cohort_id uuid NOT NULL REFERENCES iye.cohorts(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','withdrawn','completed')),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (learner_id, cohort_id)
);

CREATE TABLE iye.lesson_completions (
  id uuid PRIMARY KEY,
  learner_id uuid NOT NULL REFERENCES iye.learners(id),
  lesson_id uuid NOT NULL REFERENCES iye.lessons(id),
  lesson_version integer NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  completed_at timestamptz NOT NULL DEFAULT now(),
  idempotency_key text NOT NULL UNIQUE,
  UNIQUE (learner_id, lesson_id, lesson_version)
);

CREATE TABLE iye.points_ledger (
  id uuid PRIMARY KEY,
  learner_id uuid NOT NULL REFERENCES iye.learners(id),
  source_event text NOT NULL UNIQUE,
  points_delta integer NOT NULL CHECK (points_delta BETWEEN 0 AND 100),
  reason text NOT NULL,
  awarded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iye.projects (
  id uuid PRIMARY KEY,
  learner_id uuid NOT NULL REFERENCES iye.learners(id),
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','guardian_shared','cohort_shared')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reviewed','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iye.audit_events (
  id uuid PRIMARY KEY,
  programme_id uuid NOT NULL REFERENCES iye.programmes(id),
  actor_membership_id uuid REFERENCES iye.adult_memberships(id),
  learner_id uuid REFERENCES iye.learners(id),
  event_type text NOT NULL,
  event_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX learners_programme_status ON iye.learners(programme_id, status);
CREATE INDEX guardian_links_learner_status ON iye.guardian_links(learner_id, verification_status);
CREATE INDEX enrolments_cohort_status ON iye.enrolments(cohort_id, status);
CREATE INDEX projects_learner_visibility ON iye.projects(learner_id, visibility);
CREATE INDEX audit_events_programme_time ON iye.audit_events(programme_id, occurred_at DESC);

COMMIT;
