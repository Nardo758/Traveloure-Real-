-- 475 - Shareable plan link, RSVPs, per-event RSVPs and hearts (ledger 2026-12-08-plan-share-rsvp; Leon approved the
-- behaviour Dec 8 2026; this SQL awaits his approval).
-- SQL approved for push with this lane (Dec 9).
--
-- FOUR new tables, born empty. Additive only: nothing existing is altered, nothing is backfilled, no default rows.
-- Idempotent per AUTHORING.md (IF NOT EXISTS everywhere). No CHECK: value sets are app-enforced in
-- shared/plan-share.ts (publish-trap posture). All four tables and every index below are declared in shared/schema.ts
-- in the same commit (deploy-push durability rule).
--
-- plan_share_links: one row per minted link. `token` is the unguessable URL secret (32 random bytes, base64url, 43
-- chars), kept readable so the owner can copy it again (Decision D4). A reset sets revoked_at on the live row and
-- inserts a new one in the same transaction. The partial unique index allows ONE LIVE link per plan. A link is also
-- dead when its plan's dates have passed (computed at read time, not stored).
CREATE TABLE IF NOT EXISTS plan_share_links (
  id             VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::varchar,
  trip_id        VARCHAR NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  created_by     VARCHAR REFERENCES users(id) ON DELETE SET NULL,
  token          VARCHAR(64) NOT NULL,
  rsvp_closed_at TIMESTAMP,
  revoked_at     TIMESTAMP,
  created_at     TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_share_links_token ON plan_share_links (token);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_share_links_live_trip ON plan_share_links (trip_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_plan_share_links_trip ON plan_share_links (trip_id, created_at);

-- plan_share_rsvps: one friend's reply to the whole plan. Belongs to the PLAN (trip_id), not the link, so a reset keeps
-- replies. `name` is required; `email` is optional and is used only for plan-change updates; `marketing_opt_in`
-- is false unless the friend ticked the box, and `marketing_opt_in_at` / `consent_copy_version` record when and which
-- wording. `status` in ('going','maybe','declined'), `party_size` 1..20, `dietary_notes` only on guest-list boards:
-- all app-enforced. Only the SHA-256 of the friend's own manage key is stored; the raw key is shown once.
-- NO IP address, user agent, or session id is stored on this table.
CREATE TABLE IF NOT EXISTS plan_share_rsvps (
  id                   VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::varchar,
  trip_id              VARCHAR NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  link_id              VARCHAR REFERENCES plan_share_links(id) ON DELETE SET NULL,
  name                 VARCHAR(80) NOT NULL,
  email                VARCHAR(255),
  status               VARCHAR(16) NOT NULL,
  party_size           INTEGER NOT NULL DEFAULT 1,
  dietary_notes        VARCHAR(500),
  marketing_opt_in     BOOLEAN NOT NULL DEFAULT false,
  marketing_opt_in_at  TIMESTAMP,
  consent_copy_version VARCHAR(16),
  manage_token_sha256  VARCHAR(64) NOT NULL,
  created_at           TIMESTAMP NOT NULL DEFAULT now(),
  updated_at           TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_share_rsvps_manage ON plan_share_rsvps (manage_token_sha256);
CREATE INDEX IF NOT EXISTS idx_plan_share_rsvps_trip ON plan_share_rsvps (trip_id, created_at);

-- plan_share_rsvp_events: the same friend's answer to ONE event of the plan (a user_experiences row). Only the
-- plan's own events are accepted (app-enforced at write; reads join user_experiences.trip_id). A friend who
-- answered the plan but not an event simply has no row for it. Deleting the RSVP or the event removes the row.
CREATE TABLE IF NOT EXISTS plan_share_rsvp_events (
  id            VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::varchar,
  rsvp_id       VARCHAR NOT NULL REFERENCES plan_share_rsvps(id) ON DELETE CASCADE,
  experience_id VARCHAR NOT NULL REFERENCES user_experiences(id) ON DELETE CASCADE,
  status        VARCHAR(16) NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT now(),
  updated_at    TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_share_rsvp_events_rsvp_experience ON plan_share_rsvp_events (rsvp_id, experience_id);
CREATE INDEX IF NOT EXISTS idx_plan_share_rsvp_events_experience ON plan_share_rsvp_events (experience_id);

-- plan_share_hearts: an anonymous "I'd like this" on one plan item (group-trip plans). The voter is only the SHA-256
-- of a random key the friend's browser holds: no name, email, IP or link to an RSVP. One heart per voter per item.
-- Items are deleted and recreated by apply-to-trip, which removes their hearts (CASCADE).
CREATE TABLE IF NOT EXISTS plan_share_hearts (
  id           VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::varchar,
  trip_id      VARCHAR NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  item_id      VARCHAR NOT NULL REFERENCES itinerary_items(id) ON DELETE CASCADE,
  voter_sha256 VARCHAR(64) NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_plan_share_hearts_item_voter ON plan_share_hearts (item_id, voter_sha256);
CREATE INDEX IF NOT EXISTS idx_plan_share_hearts_trip ON plan_share_hearts (trip_id, item_id);
