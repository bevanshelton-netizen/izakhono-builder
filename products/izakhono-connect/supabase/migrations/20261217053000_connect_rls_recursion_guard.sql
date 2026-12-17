-- Avoid cross-table RLS policy recursion in CONNECT conversation membership checks.
CREATE OR REPLACE FUNCTION connect_private.is_conversation_member(p_conversation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $member_check$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL OR p_conversation_id IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.connect_members m
    WHERE m.conversation_id = p_conversation_id AND m.user_id = v_me
  );
END;
$member_check$;

CREATE OR REPLACE FUNCTION connect_private.direct_counterparty_blocked(p_conversation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $direct_block_check$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL OR p_conversation_id IS NULL THEN RETURN true; END IF;
  RETURN EXISTS (
    SELECT 1
      FROM public.connect_conversations cv
      JOIN public.connect_members them ON them.conversation_id = cv.id
     WHERE cv.id = p_conversation_id
       AND cv.kind = 'direct'
       AND them.user_id <> v_me
       AND connect_private.pair_blocked(v_me, them.user_id)
  );
END;
$direct_block_check$;

REVOKE ALL ON FUNCTION connect_private.is_conversation_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION connect_private.direct_counterparty_blocked(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION connect_private.is_conversation_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION connect_private.direct_counterparty_blocked(uuid) TO authenticated;

DROP POLICY IF EXISTS conversations_member_select ON public.connect_conversations;
CREATE POLICY conversations_member_select ON public.connect_conversations
FOR SELECT TO authenticated
USING (
  connect_private.is_conversation_member(id)
  AND NOT connect_private.direct_counterparty_blocked(id)
);

DROP POLICY IF EXISTS members_select ON public.connect_members;
CREATE POLICY members_select ON public.connect_members
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR (
    connect_private.is_conversation_member(conversation_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.connect_conversations cv
      WHERE cv.id = connect_members.conversation_id
        AND cv.kind = 'direct'
        AND connect_private.pair_blocked((SELECT auth.uid()), connect_members.user_id)
    )
  )
);

DROP POLICY IF EXISTS messages_select ON public.connect_messages;
CREATE POLICY messages_select ON public.connect_messages
FOR SELECT TO authenticated
USING (
  connect_private.is_conversation_member(conversation_id)
  AND NOT connect_private.direct_counterparty_blocked(conversation_id)
);

DROP POLICY IF EXISTS messages_insert ON public.connect_messages;
CREATE POLICY messages_insert ON public.connect_messages
FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND connect_private.is_conversation_member(conversation_id)
  AND NOT connect_private.direct_counterparty_blocked(conversation_id)
);

DROP POLICY IF EXISTS messages_update ON public.connect_messages;
CREATE POLICY messages_update ON public.connect_messages
FOR UPDATE TO authenticated
USING (
  sender_id = (SELECT auth.uid())
  AND connect_private.is_conversation_member(conversation_id)
  AND NOT connect_private.direct_counterparty_blocked(conversation_id)
)
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND connect_private.is_conversation_member(conversation_id)
  AND NOT connect_private.direct_counterparty_blocked(conversation_id)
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
