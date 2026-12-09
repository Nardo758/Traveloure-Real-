-- 471 (Market Builder P5 step 0): per-item subject key so one step can write several artifacts for one chunk.
-- Existing rows get subject_key '' and keep today's one-artifact-per-chunk behaviour.
ALTER TABLE market_build_artifacts ADD COLUMN IF NOT EXISTS subject_key text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS market_build_artifacts_subject_version_key
  ON market_build_artifacts (build_id, stage, chunk_key, subject_key, version);

DROP INDEX IF EXISTS market_build_artifacts_version_key;
