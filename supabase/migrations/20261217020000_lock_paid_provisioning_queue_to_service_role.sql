-- The paid-order provisioning queue is an internal worker boundary.
-- There are no anon/authenticated RLS policies and no customer-facing queue API.
REVOKE ALL PRIVILEGES ON TABLE public.izakhono_provisioning_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.izakhono_provisioning_jobs TO service_role;
