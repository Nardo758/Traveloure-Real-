-- 483_ready_made_live_copy.sql  (owner-approved Dec 11 2026 for local traveloure only)
-- Eleven columns, every one ADD COLUMN IF NOT EXISTS: nullable, no default, no CHECK, no index, no foreign key,
-- no backfill. Values are checked in app code (shared/schema.ts). A second run changes nothing.

-- A. The approved version stays on sale while an edit is reviewed.
-- The frozen copy buyers get: an ordinary authoring trips row made at approval. NULL = approved before this column.
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS live_trip_id varchar;
-- Listing fields edited while live, held until approved.
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS pending_changes jsonb;
-- NULL | pending | rejected. The listing's own status stays 'approved' (its CHECK is untouched).
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS edit_review_status varchar(20);
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS edit_submitted_at timestamp;

-- B. Reviewer notes, the monthly check and the pause.
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS review_notes text;            -- internal, never sent to the expert
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS recheck_warned_at timestamp;  -- the monthly check found a problem
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS paused_at timestamp;          -- NULL = not paused
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS paused_reason varchar(40);    -- recheck_unfixed | reviewer
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS recheck_failed_at timestamp;  -- kept after un-pause

-- C. The buyer concern outcome, on the purchase row. upheld | dismissed. NULL = none, or not yet resolved.
-- The resolved-at time already exists as dispute_resolved_at (migration 253).
ALTER TABLE ready_made_purchases ADD COLUMN IF NOT EXISTS dispute_outcome varchar(20);

-- D. Pets welcome on a ready-made listing. NULL = not stated, never "no".
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS pets_welcome boolean;
