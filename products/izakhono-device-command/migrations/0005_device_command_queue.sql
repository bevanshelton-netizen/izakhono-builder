-- Durable, device-bound command queue.
CREATE TABLE IF NOT EXISTS public.device_commands (
  id text PRIMARY KEY,
  organisation_id text NOT NULL,
  device_id text NOT NULL,
  proposal_id text NOT NULL,
  envelope_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','in_flight','acknowledged','expired','cancelled')),
  delivery_attempts integer NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  acknowledged_at timestamptz,
  result_json jsonb,
  FOREIGN KEY (device_id, organisation_id) REFERENCES public.devices(id, organisation_id),
  FOREIGN KEY (proposal_id) REFERENCES public.action_proposals(id)
);
CREATE INDEX IF NOT EXISTS idx_device_commands_poll
  ON public.device_commands (organisation_id, device_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_device_commands_expiry
  ON public.device_commands (expires_at) WHERE status IN ('queued','in_flight');
CREATE UNIQUE INDEX IF NOT EXISTS idx_device_commands_proposal_once
  ON public.device_commands (organisation_id, proposal_id);

-- Queue state changes are made only through the runtime service role.
-- Apply tenant RLS policies before exposing this table to client-facing roles.