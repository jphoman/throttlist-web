-- ============================================================================
-- Throttlist — creator affiliate attribution + payout ledger
-- Run AFTER beta-hardening.sql. Idempotent; run as one script.
--
-- Flow
--   1. App taps a tagged product → record_affiliate_click() (server-side):
--      resolves the creator from the post/build owner (client can't spoof it),
--      picks the creator's assigned network tag (or the master tag), writes
--      one affiliate_clicks row, and returns the tag/sub-id to put on the URL.
--   2. Monthly: scripts/import-amazon-earnings.mjs loads Amazon's Earnings
--      report (one row per item, keyed by Tracking ID) into affiliate_earnings,
--      mapped to creators via creator_affiliate_ids.
--   3. compute_creator_payouts(period) turns locked earnings into
--      creator_payouts rows for the payout processor (Stripe Connect).
--
-- Amazon constraints this encodes (Associates Program Policies, Apr 2026):
--   • Per-creator attribution uses Amazon-issued Tracking IDs (reported per ID;
--     100 per account by default). Sub-tags (ascsubtag) need Amazon approval
--     and may not be tied to a specific end user → subid_enabled=false for
--     Amazon until approval is in writing.
--   • Networks with sanctioned sub-IDs (eBay Partner Network customid,
--     AvantLink custom_tracking_code, Impact subId1) get the click id as sub-id
--     for exact per-click attribution once their rows are enabled.
-- ============================================================================


-- ─── Networks ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.affiliate_networks (
  id             text PRIMARY KEY,                -- 'amazon', 'ebay', 'avantlink'
  host_suffixes  text[] NOT NULL,                 -- matched against the URL host
  tag_param      text,                            -- e.g. 'tag' for Amazon
  master_tag     text,                            -- Throttlist's own ID
  subid_param    text,                            -- e.g. 'ascsubtag', 'customid'
  subid_enabled  boolean NOT NULL DEFAULT false,  -- only when the network allows it
  enabled        boolean NOT NULL DEFAULT true,
  created_at     timestamptz DEFAULT now()
);

INSERT INTO public.affiliate_networks (id, host_suffixes, tag_param, master_tag, subid_param, subid_enabled, enabled)
VALUES ('amazon', ARRAY['amazon.com'], 'tag', 'throttlist-20', 'ascsubtag', false, true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.affiliate_networks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "affiliate_networks_read" ON public.affiliate_networks;
CREATE POLICY "affiliate_networks_read" ON public.affiliate_networks FOR SELECT USING (true);


-- ─── Creator ↔ network tag mapping (service role assigns) ────────────────────
CREATE TABLE IF NOT EXISTS public.creator_affiliate_ids (
  creator_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  network_id    text NOT NULL REFERENCES public.affiliate_networks(id),
  tracking_tag  text NOT NULL,                    -- e.g. 'throttlist-jake-20'
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  assigned_at   timestamptz DEFAULT now(),
  PRIMARY KEY (creator_id, network_id),
  UNIQUE (network_id, tracking_tag)
);

ALTER TABLE public.creator_affiliate_ids ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "creator_affiliate_ids_owner_read" ON public.creator_affiliate_ids;
CREATE POLICY "creator_affiliate_ids_owner_read"
  ON public.creator_affiliate_ids FOR SELECT USING (creator_id = auth.uid());


-- ─── Click ledger (written only by record_affiliate_click) ───────────────────
CREATE TABLE IF NOT EXISTS public.affiliate_clicks (
  id              uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  network_id      text REFERENCES public.affiliate_networks(id),
  creator_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  post_id         uuid REFERENCES public.posts(id)    ON DELETE SET NULL,
  build_id        uuid REFERENCES public.builds(id)   ON DELETE SET NULL,
  clicker_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_self         boolean NOT NULL DEFAULT false,     -- creator clicked own link
  destination_host text,
  product_url     text,
  tag_used        text,
  created_at      timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS affiliate_clicks_creator_idx ON public.affiliate_clicks (creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS affiliate_clicks_tag_idx     ON public.affiliate_clicks (tag_used, created_at DESC);

ALTER TABLE public.affiliate_clicks ENABLE ROW LEVEL SECURITY;
-- No client policies: reads go through get_my_affiliate_summary().


CREATE OR REPLACE FUNCTION public.record_affiliate_click(
  p_product_url text,
  p_post_id     uuid DEFAULT NULL,
  p_build_id    uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  v_host     text;
  v_creator  uuid;
  v_build    uuid := p_build_id;
  v_net      public.affiliate_networks%ROWTYPE;
  v_tag      text;
  v_click    uuid;
  v_me       uuid := auth.uid();
BEGIN
  IF p_product_url IS NULL OR length(p_product_url) > 2048 THEN
    RAISE EXCEPTION 'invalid product url';
  END IF;

  v_host := lower(substring(p_product_url from '^[a-zA-Z]+://([^/:?#]+)'));

  -- Creator = owner of the post, else owner of the build. Never client-supplied.
  IF p_post_id IS NOT NULL THEN
    SELECT user_id, COALESCE(build_id, p_build_id) INTO v_creator, v_build
    FROM public.posts WHERE id = p_post_id;
  END IF;
  IF v_creator IS NULL AND p_build_id IS NOT NULL THEN
    SELECT user_id INTO v_creator FROM public.builds WHERE id = p_build_id;
  END IF;

  SELECT n.* INTO v_net
  FROM public.affiliate_networks n
  WHERE n.enabled
    AND EXISTS (
      SELECT 1 FROM unnest(n.host_suffixes) s
      WHERE v_host = s OR v_host LIKE '%.' || s
    )
  LIMIT 1;

  IF v_net.id IS NOT NULL THEN
    SELECT tracking_tag INTO v_tag
    FROM public.creator_affiliate_ids
    WHERE creator_id = v_creator AND network_id = v_net.id AND status = 'active';
    v_tag := COALESCE(v_tag, v_net.master_tag);
  END IF;

  INSERT INTO public.affiliate_clicks
    (network_id, creator_id, post_id, build_id, clicker_id, is_self, destination_host, product_url, tag_used)
  VALUES
    (v_net.id, v_creator, p_post_id, v_build, v_me, (v_me IS NOT NULL AND v_me = v_creator),
     v_host, p_product_url, v_tag)
  RETURNING id INTO v_click;

  -- Keep the discover-ranking signal (tag_click_events) fed from one place.
  IF p_post_id IS NOT NULL AND v_me IS NOT NULL THEN
    INSERT INTO public.tag_click_events (post_id, build_id, user_id, product_url)
    VALUES (p_post_id, v_build, v_me, p_product_url);
  END IF;

  RETURN jsonb_build_object(
    'click_id',    v_click,
    'network',     v_net.id,
    'tag_param',   v_net.tag_param,
    'tag',         v_tag,
    'subid_param', CASE WHEN v_net.subid_enabled THEN v_net.subid_param END,
    'subid',       CASE WHEN v_net.subid_enabled THEN replace(v_click::text, '-', '') END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_affiliate_click(text, uuid, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.record_affiliate_click(text, uuid, uuid) TO anon, authenticated;


-- ─── Earnings ledger (service role imports network reports) ──────────────────
CREATE TABLE IF NOT EXISTS public.affiliate_earnings (
  id              uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  network_id      text NOT NULL REFERENCES public.affiliate_networks(id),
  period_month    date NOT NULL,                  -- first day of the report month
  tag_used        text,                           -- Amazon Tracking ID / network tag
  subid           text,                           -- click id, where the network reports it
  creator_id      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  item_ref        text,                           -- ASIN / SKU
  item_title      text,
  shipped_at      date,
  items_shipped   integer DEFAULT 0,
  items_returned  integer DEFAULT 0,
  revenue         numeric(12,2) DEFAULT 0,
  commission      numeric(12,2) NOT NULL DEFAULT 0,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','locked','reversed')),
  imported_at     timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS affiliate_earnings_period_idx  ON public.affiliate_earnings (network_id, period_month);
CREATE INDEX IF NOT EXISTS affiliate_earnings_creator_idx ON public.affiliate_earnings (creator_id, period_month);

ALTER TABLE public.affiliate_earnings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "affiliate_earnings_owner_read" ON public.affiliate_earnings;
CREATE POLICY "affiliate_earnings_owner_read"
  ON public.affiliate_earnings FOR SELECT USING (creator_id = auth.uid());


-- ─── Payouts ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.creator_payouts (
  id              uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  creator_id      uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  period_month    date NOT NULL,
  gross_commission numeric(12,2) NOT NULL,
  share_pct       numeric(5,2)  NOT NULL CHECK (share_pct > 0 AND share_pct <= 100),
  amount          numeric(12,2) NOT NULL,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','paid','held','void')),
  processor       text,                            -- 'stripe_connect'
  processor_ref   text,                            -- transfer id
  created_at      timestamptz DEFAULT now(),
  paid_at         timestamptz,
  UNIQUE (creator_id, period_month)
);

ALTER TABLE public.creator_payouts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "creator_payouts_owner_read" ON public.creator_payouts;
CREATE POLICY "creator_payouts_owner_read"
  ON public.creator_payouts FOR SELECT USING (creator_id = auth.uid());


-- Lock a month (after Amazon has paid it, ~60 days after month end) and
-- create one payout row per creator. Service role only.
CREATE OR REPLACE FUNCTION public.compute_creator_payouts(p_period_month date, p_share_pct numeric)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE v_rows integer;
BEGIN
  UPDATE public.affiliate_earnings
  SET status = 'locked'
  WHERE period_month = p_period_month AND status = 'pending';

  INSERT INTO public.creator_payouts (creator_id, period_month, gross_commission, share_pct, amount)
  SELECT creator_id, p_period_month, SUM(commission), p_share_pct,
         round(SUM(commission) * p_share_pct / 100, 2)
  FROM public.affiliate_earnings
  WHERE period_month = p_period_month AND status = 'locked' AND creator_id IS NOT NULL
  GROUP BY creator_id
  HAVING SUM(commission) > 0
  ON CONFLICT (creator_id, period_month) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_creator_payouts(date, numeric) FROM public, anon, authenticated;


-- ─── Creator-facing summary (feeds the Pro analytics screen) ─────────────────
CREATE OR REPLACE FUNCTION public.get_my_affiliate_summary()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'clicks_30d',      (SELECT count(*) FROM public.affiliate_clicks
                         WHERE creator_id = auth.uid() AND NOT is_self
                           AND created_at > now() - interval '30 days'),
    'clicks_all',      (SELECT count(*) FROM public.affiliate_clicks
                         WHERE creator_id = auth.uid() AND NOT is_self),
    'pending_commission', (SELECT COALESCE(sum(commission), 0) FROM public.affiliate_earnings
                         WHERE creator_id = auth.uid() AND status = 'pending'),
    'paid_total',      (SELECT COALESCE(sum(amount), 0) FROM public.creator_payouts
                         WHERE creator_id = auth.uid() AND status = 'paid'),
    'has_tracking_id', EXISTS (SELECT 1 FROM public.creator_affiliate_ids
                         WHERE creator_id = auth.uid() AND status = 'active')
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_my_affiliate_summary() TO authenticated;


-- ─── Account deletion must not be blocked by payout history ──────────────────
-- Keep the payout row (tax/accounting record) but detach it from the deleted
-- profile. Also fix build_follows, which had NO ACTION on the follower FK.
ALTER TABLE public.creator_payouts ALTER COLUMN creator_id DROP NOT NULL;
ALTER TABLE public.creator_payouts DROP CONSTRAINT IF EXISTS creator_payouts_creator_id_fkey;
ALTER TABLE public.creator_payouts
  ADD CONSTRAINT creator_payouts_creator_id_fkey
  FOREIGN KEY (creator_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.build_follows DROP CONSTRAINT IF EXISTS build_follows_follower_id_fkey;
ALTER TABLE public.build_follows
  ADD CONSTRAINT build_follows_follower_id_fkey
  FOREIGN KEY (follower_id) REFERENCES auth.users(id) ON DELETE CASCADE;
