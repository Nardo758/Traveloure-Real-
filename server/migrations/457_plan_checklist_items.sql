-- Plan checklist items (PR C, ledger 2026-12-03-r3-occasion-layouts-pr-c).
-- Additive only: no CHECK, no backfill, no default rows. `due_at` is a calendar date.
-- Idempotent per AUTHORING.md.

CREATE TABLE IF NOT EXISTS plan_checklist_items (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::varchar,
  trip_id VARCHAR NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_at DATE,
  completed_at TIMESTAMP,
  position INTEGER NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT now(),
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS plan_checklist_items_trip_position_idx
  ON plan_checklist_items (trip_id, position);
