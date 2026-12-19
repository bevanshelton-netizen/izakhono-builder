-- Stable append order for the per-organisation audit hash chain.
-- Apply after 0001_initial.sql. Existing rows receive identity values.
ALTER TABLE public.audit_events
  ADD COLUMN IF NOT EXISTS audit_sequence bigint GENERATED ALWAYS AS IDENTITY;

CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_events_sequence
  ON public.audit_events (audit_sequence);
