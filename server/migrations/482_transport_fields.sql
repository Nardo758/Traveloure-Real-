-- 482_transport_fields.sql  (DRAFT for Leon's review; local traveloure / traveloure_shipqa only)
-- Additive, nullable, no default, no backfill. Values are checked in app code (shared/schema.ts), not by CHECK constraints.
-- transport_state:        included | not_included | not_stated   (NULL = not stated)
-- transport_pickup_type:  hotel | station | meeting_point | shuttle

-- Provider services (Dec 9 logistics ruling)
ALTER TABLE provider_services ADD COLUMN IF NOT EXISTS transport_state varchar(20);
ALTER TABLE provider_services ADD COLUMN IF NOT EXISTS transport_pickup_type varchar(20);
ALTER TABLE provider_services ADD COLUMN IF NOT EXISTS transport_note text;
ALTER TABLE provider_services ADD COLUMN IF NOT EXISTS transport_pickup_place text;

-- Ready-made trips (Dec 10 ruling: a ready-made comes complete)
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS transport_state varchar(20);
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS transport_pickup_type varchar(20);
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS transport_note text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS transport_pickup_place text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS good_to_know jsonb;  -- array of short strings

-- Not added on purpose: day outline (derived from each day's stops),
-- day-one station and walk minutes (from our transit tables, never typed).
