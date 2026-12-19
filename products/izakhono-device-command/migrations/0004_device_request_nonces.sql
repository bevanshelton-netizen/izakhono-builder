-- Replay protection for signed device API requests.
-- The API role must be granted INSERT/SELECT privileges only as required.
CREATE TABLE IF NOT EXISTS public.device_request_nonces (
  organisation_id text NOT NULL REFERENCES public.organisations(id),
  device_id text NOT NULL,
  nonce text NOT NULL CHECK (char_length(nonce) BETWEEN 16 AND 128),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, nonce),
  FOREIGN KEY (device_id, organisation_id)
    REFERENCES public.devices(id, organisation_id)
);

CREATE INDEX IF NOT EXISTS idx_device_request_nonces_expiry
  ON public.device_request_nonces (expires_at);

-- Run periodically from the IZAKHONO-owned runtime to bound storage growth:
-- DELETE FROM public.device_request_nonces WHERE expires_at <= now();
