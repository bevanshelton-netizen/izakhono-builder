-- IZAKHONO HOST tenant/project metadata foundation.
-- PostgreSQL 15+. This additive migration is applied by CI only to an ephemeral,
-- disposable PostgreSQL service database for RLS integration tests. The
-- control-plane service never applies it. Apply to a persistent HOST database
-- only after review, backup, and explicit environment approval.
BEGIN;

CREATE SCHEMA IF NOT EXISTS izakhono_host;

CREATE TABLE IF NOT EXISTS izakhono_host.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 160),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS izakhono_host.tenant_memberships (
  tenant_id uuid NOT NULL REFERENCES izakhono_host.tenants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','admin','operator','viewer')),
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS izakhono_host.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES izakhono_host.tenants(id) ON DELETE RESTRICT,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','suspended','archived')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS izakhono_host.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid REFERENCES izakhono_host.tenants(id) ON DELETE RESTRICT,
  project_id uuid,
  actor_user_id uuid,
  event_type text NOT NULL CHECK (length(trim(event_type)) BETWEEN 1 AND 120),
  outcome text NOT NULL CHECK (outcome IN ('allowed','denied','success','failure','recorded')),
  request_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, project_id)
    REFERENCES izakhono_host.projects(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS tenant_memberships_user_status_idx
  ON izakhono_host.tenant_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS projects_tenant_status_idx
  ON izakhono_host.projects(tenant_id, status);
CREATE INDEX IF NOT EXISTS audit_events_tenant_time_idx
  ON izakhono_host.audit_events(tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_project_time_idx
  ON izakhono_host.audit_events(project_id, occurred_at DESC);

-- Application connections must set this transaction-local value from a
-- verified identity, never from an untrusted browser-supplied tenant/user ID.
-- A custom PostgreSQL GUC is not an unforgeable identity primitive: any holder
-- of the database credential may set it. Keep DB credentials server-side only,
-- prevent arbitrary SQL execution, and treat RLS as defense in depth, not as a
-- substitute for authenticated API authorization or credential isolation.
CREATE OR REPLACE FUNCTION izakhono_host.current_user_id()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('app.izakhono.user_id', true), '')::uuid
$$;

ALTER TABLE izakhono_host.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE izakhono_host.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE izakhono_host.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE izakhono_host.audit_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_members_read_self ON izakhono_host.tenant_memberships
  FOR SELECT USING (user_id = izakhono_host.current_user_id());

CREATE POLICY tenants_read_members ON izakhono_host.tenants
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM izakhono_host.tenant_memberships m
      WHERE m.tenant_id = tenants.id
        AND m.user_id = izakhono_host.current_user_id()
        AND m.status = 'active'
    )
  );

CREATE POLICY projects_read_members ON izakhono_host.projects
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM izakhono_host.tenant_memberships m
      WHERE m.tenant_id = projects.tenant_id
        AND m.user_id = izakhono_host.current_user_id()
        AND m.status = 'active'
    )
  );

CREATE POLICY audit_events_read_members ON izakhono_host.audit_events
  FOR SELECT USING (
    tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM izakhono_host.tenant_memberships m
      WHERE m.tenant_id = audit_events.tenant_id
        AND m.user_id = izakhono_host.current_user_id()
        AND m.status = 'active'
    )
  );

CREATE POLICY audit_events_insert_self ON izakhono_host.audit_events
  FOR INSERT WITH CHECK (
    tenant_id IS NOT NULL
    AND actor_user_id = izakhono_host.current_user_id()
    AND EXISTS (
      SELECT 1 FROM izakhono_host.tenant_memberships m
      WHERE m.tenant_id = audit_events.tenant_id
        AND m.user_id = izakhono_host.current_user_id()
        AND m.status = 'active'
    )
  );

-- No UPDATE/DELETE policies are granted for audit events. Application roles
-- should receive INSERT/SELECT only on this table; never grant table ownership
-- or BYPASSRLS to runtime application credentials.
COMMENT ON SCHEMA izakhono_host IS 'IZAKHONO HOST metadata; provider-neutral PostgreSQL schema';
COMMENT ON TABLE izakhono_host.audit_events IS 'Append-only audit history; application role must not receive UPDATE or DELETE';
COMMENT ON FUNCTION izakhono_host.current_user_id() IS 'Reads transaction-local verified application identity; NULL means deny by default';

COMMIT;
