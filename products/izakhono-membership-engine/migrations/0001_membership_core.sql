-- IZAKHONO Membership & Directory Engine
-- PostgreSQL baseline. Apply only through the approved IZAKHONO migration pipeline.
-- Tenant context is supplied by the trusted application layer after FORTRESS authorization.
-- Never trust a tenant_id supplied only by an end-user request.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS membership_tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  legal_name text NOT NULL,
  display_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','suspended','closed')),
  primary_domain text,
  brand jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS membership_tenant_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('tenant_admin','membership_manager','directory_moderator','member','student','staff','workplace_partner','applicant','alumnus')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id, role)
);

CREATE TABLE IF NOT EXISTS membership_tenant_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  hostname text NOT NULL UNIQUE,
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending','verified','rejected')),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, hostname)
);

CREATE TABLE IF NOT EXISTS membership_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  amount_minor bigint NOT NULL DEFAULT 0 CHECK (amount_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  billing_interval text NOT NULL DEFAULT 'monthly'
    CHECK (billing_interval IN ('once','monthly','quarterly','annual')),
  trial_days integer NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 365),
  benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS membership_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  fortress_subject_id text,
  email text NOT NULL,
  email_normalized text NOT NULL,
  display_name text NOT NULL,
  phone text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','suspended','withdrawn')),
  profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  marketing_consent_at timestamptz,
  privacy_notice_version text,
  joined_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, email_normalized),
  UNIQUE (tenant_id, fortress_subject_id)
);

CREATE TABLE IF NOT EXISTS membership_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  member_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','trialing','active','past_due','cancelled','expired')),
  currency char(3) NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  provider text NOT NULL DEFAULT 'ikhokha' CHECK (provider = 'ikhokha'),
  provider_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, member_id) REFERENCES membership_members(tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES membership_plans(tenant_id, id),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS membership_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  owner_member_id uuid,
  listing_type text NOT NULL DEFAULT 'business'
    CHECK (listing_type IN ('business','professional','service','product','organisation')),
  name text NOT NULL,
  slug text NOT NULL,
  summary text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  category text,
  location jsonb NOT NULL DEFAULT '{}'::jsonb,
  contact jsonb NOT NULL DEFAULT '{}'::jsonb,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public','unlisted')),
  moderation_status text NOT NULL DEFAULT 'pending'
    CHECK (moderation_status IN ('pending','approved','rejected','suspended')),
  featured_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, owner_member_id) REFERENCES membership_members(tenant_id, id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, slug)
);

CREATE TABLE IF NOT EXISTS membership_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  author_member_id uuid,
  content_type text NOT NULL CHECK (content_type IN ('article','resource','announcement','podcast','video')),
  title text NOT NULL,
  slug text NOT NULL,
  body text NOT NULL DEFAULT '',
  access_level text NOT NULL DEFAULT 'public'
    CHECK (access_level IN ('public','member','paid_member','admin')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','published','archived')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, author_member_id) REFERENCES membership_members(tenant_id, id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, slug)
);

CREATE TABLE IF NOT EXISTS membership_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  title text NOT NULL,
  slug text NOT NULL,
  description text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  venue jsonb NOT NULL DEFAULT '{}'::jsonb,
  price_minor bigint NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled','completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, slug),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS membership_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL,
  reviewer_member_id uuid NOT NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','rejected','hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, listing_id) REFERENCES membership_listings(tenant_id, id),
  FOREIGN KEY (tenant_id, reviewer_member_id) REFERENCES membership_members(tenant_id, id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, listing_id, reviewer_member_id)
);

CREATE TABLE IF NOT EXISTS membership_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  listing_id uuid,
  sender_name text NOT NULL,
  sender_email text NOT NULL,
  message text NOT NULL,
  consent_record jsonb NOT NULL,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','assigned','responded','closed','spam')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, listing_id) REFERENCES membership_listings(tenant_id, id),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS membership_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  subscription_id uuid,
  provider text NOT NULL CHECK (provider = 'ikhokha'),
  provider_event_id text NOT NULL,
  provider_reference text,
  event_type text NOT NULL,
  amount_minor bigint CHECK (amount_minor IS NULL OR amount_minor >= 0),
  currency char(3),
  verified boolean NOT NULL DEFAULT false,
  processed_at timestamptz,
  received_at timestamptz NOT NULL DEFAULT now(),
  payload_digest text NOT NULL,
  FOREIGN KEY (tenant_id, subscription_id) REFERENCES membership_subscriptions(tenant_id, id),
  UNIQUE (provider, provider_event_id)
);

CREATE TABLE IF NOT EXISTS membership_audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES membership_tenants(id) ON DELETE CASCADE,
  actor_subject text NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id text,
  outcome text NOT NULL CHECK (outcome IN ('allowed','denied')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS membership_tenant_roles_user_idx ON membership_tenant_roles(tenant_id, user_id, status);
CREATE INDEX IF NOT EXISTS membership_members_tenant_status_idx ON membership_members(tenant_id, status);
CREATE INDEX IF NOT EXISTS membership_subscriptions_due_idx ON membership_subscriptions(tenant_id, status, current_period_end);
CREATE INDEX IF NOT EXISTS membership_listings_search_idx ON membership_listings(tenant_id, moderation_status, visibility, category);
CREATE INDEX IF NOT EXISTS membership_content_publish_idx ON membership_content(tenant_id, status, published_at);
CREATE INDEX IF NOT EXISTS membership_events_upcoming_idx ON membership_events(tenant_id, status, starts_at);
CREATE INDEX IF NOT EXISTS membership_leads_inbox_idx ON membership_leads(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS membership_audit_tenant_time_idx ON membership_audit_events(tenant_id, created_at DESC);

-- Fail closed: missing tenant context returns no rows and permits no writes.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'membership_tenant_roles','membership_tenant_domains','membership_plans','membership_members',
    'membership_subscriptions','membership_listings','membership_content',
    'membership_events','membership_reviews','membership_leads',
    'membership_payment_events','membership_audit_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t
    );
  END LOOP;
END $$;

-- The tenant registry is readable only in trusted control-plane flows.
ALTER TABLE membership_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_registry_context ON membership_tenants
  USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);

COMMENT ON TABLE membership_tenant_roles IS 'FORTRESS-authenticated user role assignments scoped to one membership tenant.';
COMMENT ON TABLE membership_tenants IS 'Independent membership organisations hosted by IZAKHONO.';
COMMENT ON TABLE membership_payment_events IS 'Idempotent iKhokha event ledger; only verified authoritative events may mutate subscription state.';

-- API clients have no direct table privileges. Trusted FORTRESS-backed service operations use service_role.
REVOKE ALL ON TABLE public.membership_tenants, public.membership_tenant_roles, public.membership_tenant_domains, public.membership_plans, public.membership_members, public.membership_subscriptions, public.membership_listings, public.membership_content, public.membership_events, public.membership_reviews, public.membership_leads, public.membership_payment_events, public.membership_audit_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.membership_tenants, public.membership_tenant_roles, public.membership_tenant_domains, public.membership_plans, public.membership_members, public.membership_subscriptions, public.membership_listings, public.membership_content, public.membership_events, public.membership_reviews, public.membership_leads, public.membership_payment_events, public.membership_audit_events TO service_role;
