import { dbFetch } from './server-db';

/**
 * Records feature usage only when the workspace has a verified paid commercial order.
 * Event keys are idempotent; callers must use a stable request/job identifier.
 */
export async function recordPaidWorkspaceUsage(input: {
  workspaceId: string;
  eventType: 'growth_plan_generated'|'lead_captured'|'crm_record_created'|'booking_requested'|'booking_confirmed'|'reception_conversation_handled'|'website_published'|'campaign_published';
  eventKey: string;
  source?: string;
  metadata?: Record<string, unknown>;
}) {
  if (!input.workspaceId || !input.eventKey) return null;
  return dbFetch('rpc/record_business_engine_usage', {
    method: 'POST',
    body: JSON.stringify({
      p_workspace_id: input.workspaceId,
      p_event_type: input.eventType,
      p_event_key: input.eventKey,
      p_source: input.source || 'business_engine',
      p_metadata: input.metadata || {},
    }),
  });
}
