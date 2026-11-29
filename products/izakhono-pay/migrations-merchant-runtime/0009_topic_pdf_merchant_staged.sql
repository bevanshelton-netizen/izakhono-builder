-- Stage Topic PDF Publishing as a merchant application in IZAKHONO PAY.
-- This does not activate the merchant, issue an API key, or enable live payments.
INSERT OR IGNORE INTO merchant_apps (
  id, slug, display_name, status, fortress_required, metadata_json
) VALUES (
  'm_topic_pdfs',
  'topic-pdfs',
  'Topic PDF Publishing',
  'staged',
  1,
  '{"programme":"topic-pdf-publishing","activation":"blocked_pending_owner_approval_and_provider_verification"}'
);
