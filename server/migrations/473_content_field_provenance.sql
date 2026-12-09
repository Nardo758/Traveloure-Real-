-- 473 (Market Builder P5): per-field provenance, one row per stored field (spec 5.4, which called it 470).
-- Born empty. No Kyoto backfill (13.5 is described only). New builder rows may not use 'legacy_unknown' (app-enforced).
CREATE TABLE IF NOT EXISTS content_field_provenance (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type  text NOT NULL,
  entity_id    text NOT NULL,
  field_name   text NOT NULL,
  source_type  text NOT NULL CHECK (source_type IN ('traveloure','official','open_data','partner','lookup')),
  source_id    text,
  source_url   text,
  licence      text,
  licence_url  text,
  fetched_at   timestamptz,
  quote        text,
  authored_by  text,
  approved_by  text,
  approved_on  date,
  build_id     uuid,
  status       text NOT NULL DEFAULT 'current' CHECK (status IN ('current','superseded','legacy_unknown')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT content_field_provenance_lookup_pointer_only
    CHECK (source_type <> 'lookup' OR (quote IS NULL AND licence IS NULL AND licence_url IS NULL AND authored_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS content_field_provenance_current_key
  ON content_field_provenance (entity_type, entity_id, field_name) WHERE status = 'current';
CREATE INDEX IF NOT EXISTS content_field_provenance_build_idx ON content_field_provenance (build_id);
