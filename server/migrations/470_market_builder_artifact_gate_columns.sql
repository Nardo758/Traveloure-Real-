-- 470 (Market Builder P4 completion): versioned artifacts, gate snapshots, wider spent scale.
-- Additive and re-runnable.

ALTER TABLE market_build_artifacts ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'generic';
ALTER TABLE market_build_artifacts ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft';
ALTER TABLE market_build_artifacts ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
ALTER TABLE market_build_artifacts ADD COLUMN IF NOT EXISTS supersedes_id uuid REFERENCES market_build_artifacts(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'market_build_artifacts_status_check'
  ) THEN
    ALTER TABLE market_build_artifacts
      ADD CONSTRAINT market_build_artifacts_status_check
      CHECK (status IN ('draft', 'accepted', 'rejected', 'superseded'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS market_build_artifacts_version_key
  ON market_build_artifacts (build_id, stage, chunk_key, version);

ALTER TABLE market_build_gates ADD COLUMN IF NOT EXISTS snapshot_hash text;
ALTER TABLE market_build_gates ADD COLUMN IF NOT EXISTS checks jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE market_builds ALTER COLUMN spent_usd TYPE numeric(12,6);
