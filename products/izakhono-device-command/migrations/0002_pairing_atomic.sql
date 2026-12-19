-- Atomic, replay-safe pairing challenge consumption.
-- Run inside the IZAKHONO-owned PostgreSQL runtime after 0001_initial.sql.
-- The application DB role must be granted EXECUTE explicitly by the deployment
-- administrator; this function is SECURITY INVOKER and does not bypass RLS.

CREATE SCHEMA IF NOT EXISTS izakhono_private;

CREATE OR REPLACE FUNCTION izakhono_private.consume_pairing_challenge(
  p_id text,
  p_device_id text,
  p_challenge_hash text,
  p_now timestamptz
)
RETURNS TABLE (
  id text,
  organisation_id text,
  device_id text,
  challenge_hash text,
  created_at timestamptz,
  expires_at timestamptz,
  consumed_at timestamptz
)
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
  UPDATE public.pairing_challenges AS challenge
     SET consumed_at = p_now
   WHERE challenge.id = p_id
     AND challenge.device_id = p_device_id
     AND challenge.challenge_hash = p_challenge_hash
     AND challenge.consumed_at IS NULL
     AND challenge.expires_at > p_now
  RETURNING challenge.id,
            challenge.organisation_id,
            challenge.device_id,
            challenge.challenge_hash,
            challenge.created_at,
            challenge.expires_at,
            challenge.consumed_at;
$function$;

REVOKE ALL ON FUNCTION izakhono_private.consume_pairing_challenge(text, text, text, timestamptz) FROM PUBLIC;

COMMENT ON FUNCTION izakhono_private.consume_pairing_challenge(text, text, text, timestamptz)
IS 'Atomically consumes one unexpired pairing challenge exactly once; returns zero rows for replay, mismatch or expiry.';

-- The deployment administrator should grant EXECUTE only to the dedicated
-- authenticated API service role after confirming its RLS/tenant design:
-- GRANT USAGE ON SCHEMA izakhono_private TO izakhono_device_api;
-- GRANT EXECUTE ON FUNCTION izakhono_private.consume_pairing_challenge(text, text, text, timestamptz) TO izakhono_device_api;
