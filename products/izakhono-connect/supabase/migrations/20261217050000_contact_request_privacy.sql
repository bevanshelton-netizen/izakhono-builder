-- IZAKHONO CONNECT: privacy-preserving contact requests, blocking and reporting.
-- New contact discovery is opt-in. Direct conversations are created only after recipient acceptance.

ALTER TABLE public.connect_profiles
  ADD COLUMN IF NOT EXISTS discoverable_by_email boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.connect_contact_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','declined','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (sender_id <> recipient_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS connect_contact_requests_pending_pair_uidx
  ON public.connect_contact_requests(sender_id, recipient_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS connect_contact_requests_recipient_pending_idx
  ON public.connect_contact_requests(recipient_id, created_at DESC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS connect_contact_requests_sender_pending_idx
  ON public.connect_contact_requests(sender_id, created_at DESC) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.connect_blocks (
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS connect_blocks_blocked_idx ON public.connect_blocks(blocked_id);

CREATE TABLE IF NOT EXISTS public.connect_contact_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 2 AND 50),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','actioned','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reporter_id <> target_user_id)
);
CREATE INDEX IF NOT EXISTS connect_contact_reports_new_idx
  ON public.connect_contact_reports(created_at) WHERE status = 'new';

CREATE TABLE IF NOT EXISTS public.connect_contact_rate_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connect_contact_rate_events_user_type_time_idx
  ON public.connect_contact_rate_events(user_id, event_type, created_at DESC);

ALTER TABLE public.connect_contact_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connect_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connect_contact_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connect_contact_rate_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.connect_contact_requests, public.connect_blocks,
  public.connect_contact_reports, public.connect_contact_rate_events FROM PUBLIC, anon, authenticated;

CREATE SCHEMA IF NOT EXISTS connect_private;
REVOKE ALL ON SCHEMA connect_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA connect_private TO authenticated;

CREATE OR REPLACE FUNCTION connect_private.pair_blocked(p_user_a uuid, p_user_b uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL OR v_me NOT IN (p_user_a, p_user_b) THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.connect_blocks b
    WHERE (b.blocker_id = p_user_a AND b.blocked_id = p_user_b)
       OR (b.blocker_id = p_user_b AND b.blocked_id = p_user_a)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_set_email_discoverability(p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  UPDATE public.connect_profiles
     SET discoverable_by_email = coalesce(p_enabled, false),
         updated_at = now()
   WHERE id = v_me;
  IF NOT FOUND THEN RAISE EXCEPTION 'CONNECT profile required'; END IF;
  RETURN coalesce(p_enabled, false);
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_request_contact_by_email(p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_target uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_count integer;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF v_email = '' OR char_length(v_email) > 254 OR position('@' in v_email) < 2 THEN
    RAISE EXCEPTION 'Enter a valid email address';
  END IF;

  SELECT count(*) INTO v_count
    FROM public.connect_contact_rate_events e
   WHERE e.user_id = v_me AND e.event_type = 'email_lookup'
     AND e.created_at > now() - interval '1 hour';
  IF v_count >= 10 THEN RAISE EXCEPTION 'Contact lookup limit reached. Try again later.'; END IF;
  INSERT INTO public.connect_contact_rate_events(user_id, event_type)
  VALUES (v_me, 'email_lookup');

  SELECT cp.id INTO v_target
    FROM auth.users u
    JOIN public.connect_profiles cp ON cp.id = u.id
   WHERE lower(u.email) = v_email
     AND cp.discoverable_by_email = true
     AND cp.id <> v_me
   LIMIT 1;

  -- Deliberately identical response for unknown, undiscoverable, blocked and already-pending accounts.
  IF v_target IS NULL THEN RETURN 'request_sent_if_available'; END IF;
  IF connect_private.pair_blocked(v_me, v_target) THEN RETURN 'request_sent_if_available'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.connect_members a
    JOIN public.connect_members b ON b.conversation_id = a.conversation_id
    JOIN public.connect_conversations cv ON cv.id = a.conversation_id
    WHERE a.user_id = v_me AND b.user_id = v_target AND cv.kind = 'direct'
  ) THEN
    RETURN 'already_connected';
  END IF;

  INSERT INTO public.connect_contact_requests(sender_id, recipient_id)
  VALUES (v_me, v_target)
  ON CONFLICT (sender_id, recipient_id) WHERE status = 'pending' DO NOTHING;

  RETURN 'request_sent_if_available';
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_list_contact_requests()
RETURNS TABLE (
  request_id uuid,
  direction text,
  contact_user_id uuid,
  display_name text,
  avatar_url text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  RETURN QUERY
    SELECT q.request_id, q.direction, q.contact_user_id, q.display_name, q.avatar_url, q.created_at
      FROM (
        SELECT r.id AS request_id, 'incoming'::text AS direction, r.sender_id AS contact_user_id,
               coalesce(p.display_name, 'CONNECT user') AS display_name, p.avatar_url, r.created_at
          FROM public.connect_contact_requests r
          LEFT JOIN public.connect_profiles p ON p.id = r.sender_id
         WHERE r.recipient_id = v_me AND r.status = 'pending'
        UNION ALL
        SELECT r.id AS request_id, 'outgoing'::text AS direction, r.recipient_id AS contact_user_id,
               coalesce(p.display_name, 'CONNECT user') AS display_name, p.avatar_url, r.created_at
          FROM public.connect_contact_requests r
          LEFT JOIN public.connect_profiles p ON p.id = r.recipient_id
         WHERE r.sender_id = v_me AND r.status = 'pending'
      ) q
     ORDER BY q.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_respond_contact_request(p_request_id uuid, p_decision text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_req public.connect_contact_requests%ROWTYPE;
  v_conversation uuid;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('accept','decline') THEN RAISE EXCEPTION 'Invalid decision'; END IF;

  SELECT * INTO v_req
    FROM public.connect_contact_requests
   WHERE id = p_request_id
   FOR UPDATE;
  IF NOT FOUND OR v_req.recipient_id <> v_me OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Contact request not available';
  END IF;

  IF p_decision = 'decline' THEN
    UPDATE public.connect_contact_requests
       SET status = 'declined', responded_at = now()
     WHERE id = v_req.id;
    RETURN NULL;
  END IF;

  IF connect_private.pair_blocked(v_me, v_req.sender_id) THEN
    UPDATE public.connect_contact_requests
       SET status = 'declined', responded_at = now()
     WHERE id = v_req.id;
    RETURN NULL;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    least(v_me::text, v_req.sender_id::text) || ':' ||
    greatest(v_me::text, v_req.sender_id::text), 0
  ));

  SELECT a.conversation_id INTO v_conversation
    FROM public.connect_members a
    JOIN public.connect_members b ON b.conversation_id = a.conversation_id
    JOIN public.connect_conversations cv ON cv.id = a.conversation_id
   WHERE a.user_id = v_me AND b.user_id = v_req.sender_id AND cv.kind = 'direct'
   LIMIT 1;

  IF v_conversation IS NULL THEN
    INSERT INTO public.connect_conversations(kind, created_by)
    VALUES ('direct', v_req.sender_id)
    RETURNING id INTO v_conversation;
    INSERT INTO public.connect_members(conversation_id, user_id, role)
    VALUES (v_conversation, v_req.sender_id, 'owner'),
           (v_conversation, v_me, 'member')
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
  END IF;

  UPDATE public.connect_contact_requests
     SET status = 'accepted', responded_at = now()
   WHERE id = v_req.id;
  RETURN v_conversation;
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_block_user(p_target_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_target_user_id IS NULL OR p_target_user_id = v_me THEN
    RAISE EXCEPTION 'Invalid user';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_target_user_id) THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  INSERT INTO public.connect_blocks(blocker_id, blocked_id)
  VALUES (v_me, p_target_user_id)
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;

  UPDATE public.connect_contact_requests
     SET status = 'declined', responded_at = now()
   WHERE status = 'pending'
     AND ((sender_id = v_me AND recipient_id = p_target_user_id)
       OR (sender_id = p_target_user_id AND recipient_id = v_me));
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_unblock_user(p_target_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  DELETE FROM public.connect_blocks
   WHERE blocker_id = v_me AND blocked_id = p_target_user_id;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_list_blocked_users()
RETURNS TABLE (
  blocked_user_id uuid,
  display_name text,
  avatar_url text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $blocked_list$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  RETURN QUERY
    SELECT b.blocked_id, coalesce(p.display_name, 'CONNECT user'), p.avatar_url, b.created_at
      FROM public.connect_blocks b
      LEFT JOIN public.connect_profiles p ON p.id = b.blocked_id
     WHERE b.blocker_id = v_me
     ORDER BY b.created_at DESC;
END;
$blocked_list$;

CREATE OR REPLACE FUNCTION public.connect_report_user(p_target_user_id uuid, p_reason text, p_details text DEFAULT '')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_count integer;
  v_report uuid;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_target_user_id IS NULL OR p_target_user_id = v_me THEN RAISE EXCEPTION 'Invalid report target'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 2 AND 50 THEN
    RAISE EXCEPTION 'Select a valid report reason';
  END IF;
  IF char_length(coalesce(p_details, '')) > 1000 THEN RAISE EXCEPTION 'Report details are too long'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_target_user_id) THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  SELECT count(*) INTO v_count
    FROM public.connect_contact_rate_events e
   WHERE e.user_id = v_me AND e.event_type = 'user_report'
     AND e.created_at > now() - interval '24 hours';
  IF v_count >= 5 THEN RAISE EXCEPTION 'Daily report limit reached'; END IF;
  INSERT INTO public.connect_contact_rate_events(user_id, event_type)
  VALUES (v_me, 'user_report');

  INSERT INTO public.connect_contact_reports(reporter_id, target_user_id, reason, details)
  VALUES (v_me, p_target_user_id, btrim(p_reason), coalesce(p_details, ''))
  RETURNING id INTO v_report;
  RETURN v_report;
END;
$$;

-- A block hides the blocked party's direct-chat history, profile and presence from both sides.
DROP POLICY IF EXISTS messages_select ON public.connect_messages;
CREATE POLICY messages_select ON public.connect_messages
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.connect_members m
    WHERE m.conversation_id = connect_messages.conversation_id
      AND m.user_id = (SELECT auth.uid())
  )
  AND NOT EXISTS (
    SELECT 1
      FROM public.connect_conversations cv
      JOIN public.connect_members them ON them.conversation_id = cv.id
     WHERE cv.id = connect_messages.conversation_id
       AND cv.kind = 'direct'
       AND them.user_id <> (SELECT auth.uid())
       AND connect_private.pair_blocked((SELECT auth.uid()), them.user_id)
  )
);

DROP POLICY IF EXISTS messages_insert ON public.connect_messages;
CREATE POLICY messages_insert ON public.connect_messages
FOR INSERT TO authenticated
WITH CHECK (
  (SELECT auth.uid()) = sender_id
  AND EXISTS (
    SELECT 1 FROM public.connect_members m
    WHERE m.conversation_id = connect_messages.conversation_id
      AND m.user_id = (SELECT auth.uid())
  )
  AND NOT EXISTS (
    SELECT 1
      FROM public.connect_conversations cv
      JOIN public.connect_members them ON them.conversation_id = cv.id
     WHERE cv.id = connect_messages.conversation_id
       AND cv.kind = 'direct'
       AND them.user_id <> (SELECT auth.uid())
       AND connect_private.pair_blocked((SELECT auth.uid()), them.user_id)
  )
);

DROP POLICY IF EXISTS messages_update ON public.connect_messages;
CREATE POLICY messages_update ON public.connect_messages
FOR UPDATE TO authenticated
USING (
  (SELECT auth.uid()) = sender_id
  AND NOT EXISTS (
    SELECT 1
      FROM public.connect_conversations cv
      JOIN public.connect_members them ON them.conversation_id = cv.id
     WHERE cv.id = connect_messages.conversation_id
       AND cv.kind = 'direct'
       AND them.user_id <> (SELECT auth.uid())
       AND connect_private.pair_blocked((SELECT auth.uid()), them.user_id)
  )
)
WITH CHECK (
  (SELECT auth.uid()) = sender_id
  AND EXISTS (
    SELECT 1 FROM public.connect_members m
    WHERE m.conversation_id = connect_messages.conversation_id
      AND m.user_id = (SELECT auth.uid())
  )
  AND NOT EXISTS (
    SELECT 1
      FROM public.connect_conversations cv
      JOIN public.connect_members them ON them.conversation_id = cv.id
     WHERE cv.id = connect_messages.conversation_id
       AND cv.kind = 'direct'
       AND them.user_id <> (SELECT auth.uid())
       AND connect_private.pair_blocked((SELECT auth.uid()), them.user_id)
  )
);

DROP POLICY IF EXISTS profiles_select ON public.connect_profiles;
CREATE POLICY profiles_select ON public.connect_profiles
FOR SELECT TO authenticated
USING (
  id = (SELECT auth.uid())
  OR (
    NOT connect_private.pair_blocked((SELECT auth.uid()), id)
    AND EXISTS (
      SELECT 1
        FROM public.connect_members me
        JOIN public.connect_members them ON them.conversation_id = me.conversation_id
       WHERE me.user_id = (SELECT auth.uid())
         AND them.user_id = connect_profiles.id
    )
  )
);

DROP POLICY IF EXISTS connect_presence_select ON public.connect_presence;
CREATE POLICY connect_presence_select ON public.connect_presence
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR (
    NOT connect_private.pair_blocked((SELECT auth.uid()), user_id)
    AND EXISTS (
      SELECT 1
        FROM public.connect_members me
        JOIN public.connect_members them ON them.conversation_id = me.conversation_id
       WHERE me.user_id = (SELECT auth.uid())
         AND them.user_id = connect_presence.user_id
    )
  )
);

DROP POLICY IF EXISTS conversations_member_select ON public.connect_conversations;
CREATE POLICY conversations_member_select ON public.connect_conversations
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.connect_members m
    WHERE m.conversation_id = connect_conversations.id
      AND m.user_id = (SELECT auth.uid())
  )
  AND NOT EXISTS (
    SELECT 1
      FROM public.connect_members them
     WHERE them.conversation_id = connect_conversations.id
       AND them.user_id <> (SELECT auth.uid())
       AND connect_conversations.kind = 'direct'
       AND connect_private.pair_blocked((SELECT auth.uid()), them.user_id)
  )
);

DROP POLICY IF EXISTS members_select ON public.connect_members;
CREATE POLICY members_select ON public.connect_members
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR (
    EXISTS (
      SELECT 1 FROM public.connect_members me
      WHERE me.conversation_id = connect_members.conversation_id
        AND me.user_id = (SELECT auth.uid())
    )
    AND NOT EXISTS (
      SELECT 1
        FROM public.connect_conversations cv
       WHERE cv.id = connect_members.conversation_id
         AND cv.kind = 'direct'
         AND connect_private.pair_blocked((SELECT auth.uid()), connect_members.user_id)
    )
  )
);

-- Retire the old account-enumeration and immediate-contact APIs.
REVOKE ALL ON FUNCTION public.connect_find_user(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connect_create_direct(uuid) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION connect_private.pair_blocked(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_set_email_discoverability(boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_request_contact_by_email(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_list_contact_requests() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_respond_contact_request(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_block_user(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_unblock_user(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_list_blocked_users() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.connect_report_user(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION connect_private.pair_blocked(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_set_email_discoverability(boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_request_contact_by_email(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_list_contact_requests() TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_respond_contact_request(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_block_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_unblock_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_list_blocked_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.connect_report_user(uuid, text, text) TO authenticated;
