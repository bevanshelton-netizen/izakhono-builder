-- ALLSPORT TOURS migration 0005: privacy notice acknowledgement on public enquiries
ALTER TABLE public_enquiries
  ADD COLUMN IF NOT EXISTS privacy_notice_version text,
  ADD COLUMN IF NOT EXISTS privacy_acknowledged_at timestamptz;

CREATE INDEX IF NOT EXISTS public_enquiries_privacy_version_idx
  ON public_enquiries(privacy_notice_version, created_at DESC);
