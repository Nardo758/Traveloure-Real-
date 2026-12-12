-- 485_expert_event_submissions.sql  (owner-approved Dec 11 2026 for local traveloure only)
-- Local events posted by local experts and checked by our team before they reach the feed.
-- Additive only: one new table with two plain indexes, and four nullable columns on city_events.
-- No CHECK, no default on a status column, no backfill, no change to an existing column. Value sets are checked in
-- app code (shared/expert-local-events.ts). A second run changes nothing.

-- A. One new table: what a local expert posted, and its review. Born empty.
-- An unverified event never enters city_events, so no feed reader has to learn a new filter.
-- The table is created by this file, so its two indexes are born over zero rows.
CREATE TABLE IF NOT EXISTS expert_event_submissions (
  id                    varchar PRIMARY KEY,
  author_id             varchar NOT NULL REFERENCES users(id),
  -- in_review | sent_back | live | withdrawn. "Ended" is derived from the end time and never stored.
  status                varchar(20) NOT NULL,
  -- An edit to a LIVE event: NULL | pending | sent_back. The checked version stays on the feed meanwhile.
  edit_review_status    varchar(20),

  title                 varchar(300) NOT NULL,
  city                  varchar(100) NOT NULL,
  neighbourhood_id      varchar REFERENCES city_neighborhoods(id) ON DELETE SET NULL,
  venue                 varchar(300) NOT NULL,
  venue_address         text,
  venue_lat             double precision,      -- the expert's own pin on our OSM tiles
  venue_lng             double precision,
  starts_at             timestamptz NOT NULL,
  ends_at               timestamptz,
  start_time_known      boolean,               -- NULL or FALSE = date only, never shown as 00:00
  price_kind            varchar(10),           -- free | paid | NULL = show no price line
  price_cents           integer,               -- only with price_kind = paid
  price_currency        varchar(3),
  description           text,

  image_path            text,
  image_author          text,
  image_license         text,
  image_source          text,
  image_source_url      text,

  verify_kind           varchar(20),           -- link | note (no flyer upload in v1)
  verify_url            text,
  verify_note           text,                  -- the expert's note to reviewers; never public

  review_notes          text,                  -- internal; never sent to the expert
  team_message          text,                  -- sent to the expert with a send-back
  reviewer_confirmed_at timestamp,             -- the reviewer's "I checked this" tick
  submitted_at          timestamp,
  reviewed_at           timestamp,
  reviewed_by           varchar,
  city_event_id         varchar,               -- the live copy in city_events, set at approval. No FK on purpose.
  created_at            timestamp NOT NULL DEFAULT now(),
  updated_at            timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS expert_event_submissions_author_idx ON expert_event_submissions (author_id);
CREATE INDEX IF NOT EXISTS expert_event_submissions_status_idx ON expert_event_submissions (status);

-- B. Four nullable columns on the existing feed table, for facts it cannot hold today.
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS venue_address  text;          -- NULL = not stated
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS price_kind     varchar(10);   -- free | paid | NULL = no price line
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS price_cents    integer;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS price_currency varchar(3);
