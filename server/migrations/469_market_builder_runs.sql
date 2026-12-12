-- 469 (Market Builder P4): durable builds, steps, artifacts and gate rows.
-- Additive and re-runnable. No backfill. The partial unique index prevents a second active build
-- for the same market.

CREATE TABLE IF NOT EXISTS market_builds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  market_slug text NOT NULL,
  city text NOT NULL,
  country text NOT NULL,
  time_zone text NOT NULL,
  blueprint_version text NOT NULL,
  blueprint_hash text NOT NULL,
  budget_usd_cap numeric(12,2) NOT NULL DEFAULT 25,
  spent_usd numeric(12,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'queued',
  current_stage text,
  started_by text,
  cancelled_by text,
  last_error_class text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  CONSTRAINT market_builds_status_check CHECK (status IN ('queued', 'running', 'paused_budget', 'paused_error', 'awaiting_gate', 'done', 'cancelled', 'failed')),
  CONSTRAINT market_builds_budget_check CHECK (budget_usd_cap > 0),
  CONSTRAINT market_builds_spent_check CHECK (spent_usd >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS market_builds_one_active_market
  ON market_builds (market_slug)
  WHERE status IN ('queued', 'running', 'paused_budget', 'paused_error', 'awaiting_gate');

CREATE TABLE IF NOT EXISTS market_build_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  build_id uuid NOT NULL REFERENCES market_builds(id) ON DELETE CASCADE,
  stage text NOT NULL,
  chunk_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  retry_after timestamptz,
  last_error_class text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT market_build_steps_status_check CHECK (status IN ('pending', 'running', 'done', 'failed', 'dead')),
  CONSTRAINT market_build_steps_attempts_check CHECK (attempts >= 0),
  UNIQUE (build_id, stage, chunk_key)
);

CREATE INDEX IF NOT EXISTS market_build_steps_claim_idx
  ON market_build_steps (status, retry_after, lease_until);

CREATE INDEX IF NOT EXISTS market_build_steps_build_idx
  ON market_build_steps (build_id, status);

CREATE TABLE IF NOT EXISTS market_build_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  build_id uuid NOT NULL REFERENCES market_builds(id) ON DELETE CASCADE,
  stage text NOT NULL,
  chunk_key text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  authored_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS market_build_artifacts_build_idx
  ON market_build_artifacts (build_id, stage);

CREATE TABLE IF NOT EXISTS market_build_gates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  build_id uuid NOT NULL REFERENCES market_builds(id) ON DELETE CASCADE,
  gate text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (build_id, gate),
  CONSTRAINT market_build_gates_status_check CHECK (status IN ('pending', 'approved', 'changes_requested'))
);
