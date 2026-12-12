-- H2 (2026-12-05): authored, approved tile hooks.
--
-- One row per tile subject. The subject key is built at read time from a stable name/source id
-- (shared/tile-hook.ts), never a row id. Additive and idempotent; no backfill, no other table change.
-- A row is only returned to the feed when status = 'approved'; an approved row must name an approver
-- and an approval date (the CHECK below enforces that at the database).

CREATE TABLE IF NOT EXISTS tile_hooks (
  subject_key text PRIMARY KEY,
  hook text NOT NULL,
  status text NOT NULL,
  source text NOT NULL,
  approved_by text,
  approved_on date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tile_hooks_hook_len CHECK (char_length(hook) <= 90),
  CONSTRAINT tile_hooks_status_check CHECK (status IN ('draft', 'approved')),
  CONSTRAINT tile_hooks_source_check CHECK (source IN ('staff', 'expert')),
  CONSTRAINT tile_hooks_approved_fields_check
    CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_on IS NOT NULL))
);
