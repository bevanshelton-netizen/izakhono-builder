-- Add durable owner/site linkage for paid website-order claims.
-- The authenticated claim RPC is introduced in the immediately following migration.
ALTER TABLE public.izakhono_provisioning_jobs
  ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS site_id uuid REFERENCES public.sites(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.host_tenants(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS customer_setup jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS izakhono_provisioning_jobs_site_id_key
  ON public.izakhono_provisioning_jobs(site_id) WHERE site_id IS NOT NULL;
