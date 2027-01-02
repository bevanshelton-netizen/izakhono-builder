import { createBusinessStudioBridgeHandler } from './handler.mjs';

// This endpoint deliberately disables Supabase JWT verification because the
// Authorization bearer is an IZAKHONO ID session, not a Supabase Auth JWT.
// The Venture Factory API validates that session through IZAKHONO ID and then
// checks the customer's IZAKHONO ACCESS entitlement before accepting a plan.
Deno.serve(createBusinessStudioBridgeHandler());
