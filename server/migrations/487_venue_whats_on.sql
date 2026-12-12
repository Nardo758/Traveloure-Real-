-- 487: venue "what's on" pages (board-venue-whats-on, approved Dec 11 2026).
--
-- One new table, born empty, and one nullable column on city_events. No CHECK, no DEFAULT on a status column,
-- no backfill, no data. Both objects are declared in shared/schema.ts.
--
-- The unique index is on a table this same migration creates, so it is born empty and cannot be violated.
-- The new column on an existing table is nullable with no DEFAULT, no CHECK, no index and no FK
-- (the link is app-enforced: a venue_id that names no live venue draws no link).

CREATE TABLE IF NOT EXISTS event_venues (
  id               varchar(64) PRIMARY KEY,
  -- The market key the page address uses ("kyoto"), and the display city ("Kyoto").
  city_key         varchar(64)  NOT NULL,
  city             varchar(100) NOT NULL,
  -- The address segment: /venues/<city_key>/<slug>. Fixed once the page is live.
  slug             varchar(160) NOT NULL,
  name             varchar(300) NOT NULL,
  -- The matching key: lower case, accents and punctuation removed, a leading "the" dropped.
  name_key         varchar(300) NOT NULL,
  neighbourhood_id varchar REFERENCES city_neighborhoods(id) ON DELETE SET NULL,
  address          text,
  -- The venue's point. NULL = not on the map yet (no map block is drawn).
  lat              double precision,
  lng              double precision,
  -- Where the point came from: osm | admin | expert_pin. Never a Google coordinate.
  coord_source     varchar(20),
  osm_type         varchar(16),
  osm_id           bigint,
  -- The place we already hold for this venue, when there is one. Photos (place_photos), hours
  -- (place_facts) and Save are read under this key, so nothing is copied onto the venue.
  place_id         varchar(255),
  official_url     text,
  -- live | hidden. App-enforced, no CHECK. A hidden venue has no page and no links.
  status           varchar(20)  NOT NULL,
  created_at       timestamptz  NOT NULL DEFAULT now(),
  updated_at       timestamptz  NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS event_venues_city_slug_uniq ON event_venues (city_key, slug);
CREATE INDEX IF NOT EXISTS event_venues_city_name_key_idx ON event_venues (city_key, name_key);

-- NULL = this event has no venue page (today's behavior, unchanged).
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS venue_id varchar(64);
