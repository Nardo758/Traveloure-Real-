-- 471 (Market Builder P5 step 0) DRAFT ONLY - not registered, not applied.
-- Adds the per-item subject key that lets one step write several artifacts for one chunk.
-- Existing rows keep subject_key NULL, and the new unique key falls back to chunk_key so
-- the current one-artifact-per-chunk behaviour is unchanged until P5 writes a subject key.

ALTER TABLE market_build_artifacts ADD COLUMN IF NOT EXISTS subject_key text;

DROP INDEX IF EXISTS market_build_artifacts_version_key;

CREATE UNIQUE INDEX IF NOT EXISTS market_build_artifacts_subject_version_key
  ON market_build_artifacts (
    build_id,
    stage,
    chunk_key,
    COALESCE(subject_key, chunk_key),
    version
  );
