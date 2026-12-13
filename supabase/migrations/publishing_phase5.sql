-- Phase 5 publishing & growth: token hardening, publish posts, insight snapshots.
-- Apply manually in the Supabase SQL editor (same process as prior migrations).

-- ---------------------------------------------------------------------------
-- 1. Harden oauth_integrations: provider tokens must never be readable by
--    clients through PostgREST. With RLS enabled and no client policies,
--    only the service-role key (server-side) can access rows. Connection
--    *status* (non-token columns) is exposed via /api/auth/oauth/status.
-- ---------------------------------------------------------------------------
ALTER TABLE oauth_integrations ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'connected'
  CHECK (status IN ('connected', 'needs_reauth', 'revoked'));

DROP POLICY IF EXISTS "Users can view their own OAuth integrations" ON oauth_integrations;
DROP POLICY IF EXISTS "Users can insert their own OAuth integrations" ON oauth_integrations;
DROP POLICY IF EXISTS "Users can update their own OAuth integrations" ON oauth_integrations;
DROP POLICY IF EXISTS "Users can delete their own OAuth integrations" ON oauth_integrations;
-- Intentionally no replacement policies: service role bypasses RLS.

-- ---------------------------------------------------------------------------
-- 2. Publish posts: one row per intended publication. Idempotency key is
--    unique so retried submissions reconcile to the same row. Status moves
--    draft -> scheduled -> queued -> publishing -> published | failed, and
--    scheduled/draft -> cancelled. Only provider-confirmed results may be
--    marked published.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS publish_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  clip_filename TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('tiktok', 'youtube', 'instagram', 'facebook')),
  preset_id TEXT,
  caption TEXT NOT NULL DEFAULT '',
  hashtags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'queued', 'publishing', 'published', 'failed', 'cancelled')),
  scheduled_at TIMESTAMPTZ,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  published_at TIMESTAMPTZ,
  provider_post_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  failure_category TEXT,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_publish_posts_user_created ON publish_posts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_publish_posts_due ON publish_posts(status, scheduled_at)
  WHERE status IN ('scheduled', 'queued');
CREATE INDEX IF NOT EXISTS idx_publish_posts_published ON publish_posts(user_id, published_at)
  WHERE status = 'published';

ALTER TABLE publish_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own publish posts"
  ON publish_posts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own publish posts"
  ON publish_posts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own publish posts"
  ON publish_posts FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their own publish posts"
  ON publish_posts FOR DELETE USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 3. Performance snapshots: append-only provider-returned metrics. A missing
--    metric means no row (never a fabricated zero). Inserts happen only via
--    the service role from the publishing cron; clients may read their own.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS performance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES publish_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  metric TEXT NOT NULL,
  value NUMERIC NOT NULL,
  source TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_performance_snapshots_post_latest
  ON performance_snapshots(post_id, retrieved_at DESC);
CREATE INDEX IF NOT EXISTS idx_performance_snapshots_user
  ON performance_snapshots(user_id, retrieved_at DESC);

ALTER TABLE performance_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own performance snapshots"
  ON performance_snapshots FOR SELECT USING (auth.uid() = user_id);
-- Intentionally no client INSERT/UPDATE/DELETE policies: service role only.
