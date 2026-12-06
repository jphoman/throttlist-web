-- ============================================================================
-- Throttlist — Beta / App Store hardening migration
-- Run ONCE in the Supabase SQL editor. Every statement is idempotent
-- (IF NOT EXISTS / CREATE OR REPLACE / DROP ... IF EXISTS), so a re-run is safe.
--
-- Covers: like-count triggers + backfill, is_pro lockdown, notifications
-- INSERT lockdown, search_path hardening on SECURITY DEFINER functions,
-- build_follows RLS, tag_click_events lockdown, storage limits, reports +
-- blocks tables, message/comment length caps, and the conversations RPC.
-- ============================================================================


-- ─── 1. posts.like_count — trigger-maintained (was a broken client rpc write) ──
-- Replaces the client-side `update({ like_count: supabase.rpc(...) })` calls.

CREATE OR REPLACE FUNCTION public.handle_like_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.posts
  SET like_count = COALESCE(like_count, 0) + 1
  WHERE id = NEW.post_id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_like_delete()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.posts
  SET like_count = GREATEST(0, COALESCE(like_count, 0) - 1)
  WHERE id = OLD.post_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_like_insert ON public.likes;
CREATE TRIGGER trg_like_insert
  AFTER INSERT ON public.likes
  FOR EACH ROW EXECUTE FUNCTION public.handle_like_insert();

DROP TRIGGER IF EXISTS trg_like_delete ON public.likes;
CREATE TRIGGER trg_like_delete
  AFTER DELETE ON public.likes
  FOR EACH ROW EXECUTE FUNCTION public.handle_like_delete();

-- One-time backfill: recompute every post's like_count from the actual rows,
-- repairing values corrupted by the old broken client writes.
UPDATE public.posts p
SET like_count = COALESCE(c.n, 0)
FROM (
  SELECT post_id, COUNT(*) AS n FROM public.likes GROUP BY post_id
) c
WHERE p.id = c.post_id;
-- Posts with zero likes (not in the subquery) get reset to 0:
UPDATE public.posts p
SET like_count = 0
WHERE NOT EXISTS (SELECT 1 FROM public.likes l WHERE l.post_id = p.id)
  AND COALESCE(p.like_count, 0) <> 0;


-- ─── 2. is_pro lockdown — block self-granting Pro via the profiles UPDATE policy
-- The profiles_owner_update policy is row-scoped but not column-scoped, so any
-- authed user could set is_pro=true on their own row. This trigger rejects any
-- change to is_pro unless it comes from the service role (dashboard / backend).

CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.is_pro IS DISTINCT FROM OLD.is_pro
     AND COALESCE(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'is_pro can only be changed by the service role';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged ON public.profiles;
CREATE TRIGGER trg_guard_profile_privileged
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();


-- ─── 3. notifications — remove the world-open INSERT policy ─────────────────────
-- The notification triggers are SECURITY DEFINER and bypass RLS, so no client
-- INSERT policy is needed. The old `WITH CHECK (true)` let any client forge
-- "X liked your post" notifications to any user.

DROP POLICY IF EXISTS "Triggers can insert notifications" ON public.notifications;


-- ─── 4. search_path hardening on existing SECURITY DEFINER trigger functions ───
-- Re-declares each with `SET search_path` pinned (privilege-escalation footgun).
-- Bodies are unchanged from their original migrations.

CREATE OR REPLACE FUNCTION public.handle_comment_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.post_id IS NOT NULL THEN
    UPDATE public.posts SET comment_count = COALESCE(comment_count, 0) + 1 WHERE id = NEW.post_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_comment_delete()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.post_id IS NOT NULL THEN
    UPDATE public.posts SET comment_count = GREATEST(0, COALESCE(comment_count, 0) - 1) WHERE id = OLD.post_id;
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_comment_like_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.comments SET like_count = like_count + 1 WHERE id = NEW.comment_id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_comment_like_delete()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.comments SET like_count = GREATEST(0, like_count - 1) WHERE id = OLD.comment_id;  -- was NEW (null on DELETE)
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_like()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_owner UUID;
BEGIN
  SELECT user_id INTO v_owner FROM public.posts WHERE id = NEW.post_id;
  IF v_owner IS NULL OR v_owner = NEW.user_id THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_owner AND notify_likes = TRUE) THEN RETURN NEW; END IF;
  INSERT INTO public.notifications (recipient_id, actor_id, type, target_type, target_id)
  VALUES (v_owner, NEW.user_id, 'like', 'post', NEW.post_id::TEXT);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_comment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_owner UUID;
BEGIN
  SELECT user_id INTO v_owner FROM public.posts WHERE id = NEW.post_id;
  IF v_owner IS NULL OR v_owner = NEW.user_id THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_owner AND notify_comments = TRUE) THEN RETURN NEW; END IF;
  INSERT INTO public.notifications (recipient_id, actor_id, type, target_type, target_id)
  VALUES (v_owner, NEW.user_id, 'comment', 'post', NEW.post_id::TEXT);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_build_follow()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_owner UUID;
BEGIN
  SELECT user_id INTO v_owner FROM public.builds WHERE id = NEW.build_id;
  IF v_owner IS NULL OR v_owner = NEW.follower_id THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_owner AND notify_follows = TRUE) THEN RETURN NEW; END IF;
  INSERT INTO public.notifications (recipient_id, actor_id, type, target_type, target_id)
  VALUES (v_owner, NEW.follower_id, 'follow', 'build', NEW.build_id::TEXT);
  RETURN NEW;
END;
$$;


-- ─── 5. build_follows — ensure RLS is enabled and scoped to the follower ───────
-- The table is written by the client but had no policy file in the repo. These
-- are idempotent; if correct policies already exist in the dashboard they are
-- simply recreated identically.

ALTER TABLE IF EXISTS public.build_follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "build_follows_public_read" ON public.build_follows;
CREATE POLICY "build_follows_public_read"
  ON public.build_follows FOR SELECT USING (true);

DROP POLICY IF EXISTS "build_follows_owner_insert" ON public.build_follows;
CREATE POLICY "build_follows_owner_insert"
  ON public.build_follows FOR INSERT WITH CHECK (follower_id = auth.uid());

DROP POLICY IF EXISTS "build_follows_owner_delete" ON public.build_follows;
CREATE POLICY "build_follows_owner_delete"
  ON public.build_follows FOR DELETE USING (follower_id = auth.uid());


-- ─── 6. tag_click_events — require an authenticated, self-attributed insert ────
-- Was `WITH CHECK (true)` for anon+authed, allowing scripted rank inflation.
-- SELECT stays public because get_discover_users aggregates across all rows.

DROP POLICY IF EXISTS "tag_clicks_anyone_insert" ON public.tag_click_events;
CREATE POLICY "tag_clicks_authed_insert"
  ON public.tag_click_events FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND user_id = auth.uid());


-- ─── 7. Storage — cap size and restrict MIME types on the public bucket ────────
UPDATE storage.buckets
SET file_size_limit   = 10485760,  -- 10 MB
    allowed_mime_types = ARRAY['image/jpeg','image/png','image/webp']
WHERE id = 'posts';


-- ─── 8. reports — user-generated-content reporting (App Store Guideline 1.2) ───
CREATE TABLE IF NOT EXISTS public.reports (
  id           uuid default gen_random_uuid() primary key,
  reporter_id  uuid references public.profiles(id) on delete cascade not null,
  target_type  text not null check (target_type in ('post','comment','profile','message','build')),
  target_id    text not null,
  reason       text,
  status       text not null default 'open' check (status in ('open','reviewed','actioned','dismissed')),
  created_at   timestamptz default now()
);

CREATE INDEX IF NOT EXISTS reports_status_idx ON public.reports(status, created_at desc);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reports_owner_insert" ON public.reports;
CREATE POLICY "reports_owner_insert"
  ON public.reports FOR INSERT WITH CHECK (reporter_id = auth.uid());

-- A reporter can see the reports they filed; triage happens via the dashboard.
DROP POLICY IF EXISTS "reports_owner_read" ON public.reports;
CREATE POLICY "reports_owner_read"
  ON public.reports FOR SELECT USING (reporter_id = auth.uid());


-- ─── 9. blocks — user blocking (App Store Guideline 1.2) ───────────────────────
CREATE TABLE IF NOT EXISTS public.blocks (
  blocker_id  uuid references public.profiles(id) on delete cascade not null,
  blocked_id  uuid references public.profiles(id) on delete cascade not null,
  created_at  timestamptz default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS blocks_blocked_idx ON public.blocks(blocked_id);

ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

-- A user can see and manage only the blocks they created.
DROP POLICY IF EXISTS "blocks_owner_read" ON public.blocks;
CREATE POLICY "blocks_owner_read"
  ON public.blocks FOR SELECT USING (blocker_id = auth.uid());

DROP POLICY IF EXISTS "blocks_owner_insert" ON public.blocks;
CREATE POLICY "blocks_owner_insert"
  ON public.blocks FOR INSERT WITH CHECK (blocker_id = auth.uid());

DROP POLICY IF EXISTS "blocks_owner_delete" ON public.blocks;
CREATE POLICY "blocks_owner_delete"
  ON public.blocks FOR DELETE USING (blocker_id = auth.uid());

-- Prevent sending a DM to someone who has blocked you (defense in depth; the
-- client also hides blocked users). Replaces the plain sender-only INSERT check.
DROP POLICY IF EXISTS "messages_sender_insert" ON public.messages;
CREATE POLICY "messages_sender_insert"
  ON public.messages FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND NOT EXISTS (
      SELECT 1 FROM public.blocks b
      WHERE b.blocker_id = recipient_id AND b.blocked_id = auth.uid()
    )
  );


-- ─── 10. Length caps on free-text so a client can't post unbounded blobs ───────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'messages_body_len') THEN
    ALTER TABLE public.messages
      ADD CONSTRAINT messages_body_len CHECK (char_length(body) <= 4000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'comments_body_len') THEN
    ALTER TABLE public.comments
      ADD CONSTRAINT comments_body_len CHECK (char_length(body) <= 2000);
  END IF;
END $$;


-- ─── 11. get_conversations RPC — one row per DM partner, server-side ───────────
-- Replaces the client that downloaded the full message history and computed
-- unread counts with an O(n^2) client-side loop on every Messages focus.
-- Excludes partners the caller has blocked.

CREATE OR REPLACE FUNCTION public.get_conversations(me uuid)
RETURNS TABLE (
  other_user_id    uuid,
  username         text,
  display_name     text,
  avatar_url       text,
  last_message     text,
  last_message_at  timestamptz,
  unread_count     bigint,
  is_from_me       boolean
)
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = public, pg_temp AS $$
  WITH threads AS (
    SELECT
      CASE WHEN m.sender_id = me THEN m.recipient_id ELSE m.sender_id END AS partner_id,
      m.body, m.created_at, m.sender_id, m.recipient_id, m.is_read
    FROM public.messages m
    WHERE (m.sender_id = me OR m.recipient_id = me)
  ),
  latest AS (
    SELECT DISTINCT ON (partner_id)
      partner_id, body, created_at, sender_id
    FROM threads
    ORDER BY partner_id, created_at DESC
  ),
  unread AS (
    SELECT partner_id, COUNT(*) AS n
    FROM threads
    WHERE sender_id = partner_id AND recipient_id = me AND is_read = FALSE
    GROUP BY partner_id
  )
  SELECT
    l.partner_id,
    p.username,
    p.display_name,
    COALESCE(p.avatar_url, ''),
    l.body,
    l.created_at,
    COALESCE(u.n, 0),
    (l.sender_id = me)
  FROM latest l
  JOIN public.profiles p ON p.id = l.partner_id
  LEFT JOIN unread u ON u.partner_id = l.partner_id
  WHERE NOT EXISTS (
    SELECT 1 FROM public.blocks b
    WHERE b.blocker_id = me AND b.blocked_id = l.partner_id
  )
  ORDER BY l.created_at DESC;
$$;


-- ─── 12. (Optional) drop the unusable mfa_backup_codes table ───────────────────
-- The app no longer generates or redeems backup codes (they were insecure and
-- had no login path). Uncomment to remove the dead table entirely:
-- DROP TABLE IF EXISTS public.mfa_backup_codes;
