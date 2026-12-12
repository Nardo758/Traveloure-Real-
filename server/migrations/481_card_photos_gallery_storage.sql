-- 481 (card photos, gallery and storage) — DRAFT FOR OWNER REVIEW. NOT REGISTERED, NOT APPLIED ANYWHERE.
-- ---------------------------------------------------------------------------------------------------------------
-- Source of truth, all approved Dec 9 2026 in deepseek-rebuild-pack/design-pack-2026-12-09/:
--   README-RULINGS.md      (boards 1-5 approved; strings S1-S41; Google data is a pointer only, no Google photos)
--   card-photos-board.html boards 1 (the shared gallery) and 4 (the rulings and strings this migration implements)
--   card-photos-SOURCING-FLOW-2026-12-09.md  step D (what a proposal stores) and part 4 (storage shape)
--
-- WHAT THIS FILE IS. The storage half of the photo flow: a proposal queue that staff review one photo at a time, the
-- credit fields a kept photo needs to draw the shared credit line, and a photo list for the two kinds that have none
-- (city events, experts). It writes NO data: every table here is BORN EMPTY and there is NO backfill.
--
-- THREE THINGS MUST LAND WITH THIS FILE BEFORE IT MAY RUN (it is deliberately incomplete on its own):
--   1. shared/schema.ts must declare every table, column, constraint and index below — the deploy-push durability
--      rule. An object drizzle does not declare is DROPPED at publish and, because the migration is already stamped,
--      never recreated.
--   2. server/migrations/migration-files.ts must get its "481_card_photos_gallery_storage.sql" entry (numeric order).
--      Until then the runner cannot see this file and nothing executes.
--   3. The pull-request comment "Migration 481 SQL approved — Leon" (H-29). Merging is not approval.
--
-- REUSED, NOT ADDED (and why):
--   * area_covers (migration 466) already carries author, author_url, source_url, licence, licence_url,
--     unsplash_download_location, approved_by and approved_on. An area's researched cover publishes INTO this table,
--     so it needs no new table and no new column. (No change is made to it here.)
--   * place_photos is the gem photo list the board calls for. It is EXTENDED, not replaced or forked: `attribution`
--     stays the author display, and the link/approval fields the shared credit line needs are added beside it.
--   * provider_services.gallery_images (jsonb array of URLs) is the provider's own upload list and is reused as-is.
--     Provider uploads carry NO credit, so no column is added: a credit field here would have nothing to hold.
--   * nugget_photos belongs to an expert's knowledge claim, not to a profile gallery. Untouched.
--   * Partner feed images (Fever, Viator, hotels) are read from the feed on every render and shown with
--     "Image: {partner}" (S1). They are NOT copied into our storage and get no table (flow part 4, "Not needed").
--
-- ADDED, AND WHY:
--   * photo_proposals — ONE queue for every kind (board 4 (i)): the review gate reads it, and the live tables only
--     ever hold APPROVED photos, so a proposed or rejected photo cannot leak to a traveler through a missed status
--     check. Per-photo status is the whole point (board 4 (h), no approve-all); there is deliberately no batch
--     column and no "approved" default.
--   * city_event_photos — city events hold one image and NO list today. Board 1's gallery needs one, shaped like
--     place_photos so the two cannot drift. The event's existing single image and its credit fields STAY as the
--     cover; nothing is moved.
--   * expert_photos — an expert holds one profile image today (users.profile_image_url) and no list. Board 4 (i)
--     asks for a photo list per kind for events and for experts. NO credit columns: these are the expert's own
--     uploads and carry no line.
--   * photo_source_outcomes — the gate needs to tell "searched, nothing licensed found" (S25/S9) from "not searched"
--     (flow section 3: a run that nears its budget records "not searched", never "no licensed photo found"). One
--     small item-level table is the only honest home for that verdict; it is never a photo row.
--
-- WHAT IS APP-ENFORCED (no DB CHECK, by the standing posture):
--   * which kinds may be researched (board 4 (d)): city events, gems, area covers, ready-made heroes, and the VENUE of
--     a partner event whose feed has no image. Never provider services, never expert profiles, never a partner hotel
--     or activity. The queue's item_kind CHECK pins the five that exist; the app refuses to enqueue anything else.
--   * a replacement after a rejection (one per item, a second rejection ends it): counted from the queue's rows.
--   * the object-storage rules for an upload (JPEG/PNG by magic bytes, 5 MB cap) — the existing upload rail's rules.
--   * no batch approval: there is no column that could express one; the approve route takes one id.
--
-- STORAGE. No new bucket is needed. The app's ONE private bucket (REPLIT_OBJECT_STORAGE_BUCKET, read through
-- server/infrastructure/object-storage.ts) already holds listing photos under `gallery/<serviceId>/<32hex>.<ext>`,
-- served by a public proxy. Expert uploads need one new prefix in that same bucket: `expert/<userId>/<32hex>.<ext>`,
-- with the same magic-byte and 5 MB gates and its own proxy route. Researched (Commons/Unsplash) photos are NOT
-- copied into the bucket: the item tables hold the source URL and the credit, and Unsplash's download_location is
-- called at publish (flow section F). If a later ruling wants a local copy, the path would be
-- `photo-sources/<source>/<hash>.<ext>` and the stored image_url becomes that proxy URL.
--
-- RE-RUNNABLE: every statement is IF NOT EXISTS / guarded. Additive only: no DROP, no ALTER COLUMN, no data write.
-- ---------------------------------------------------------------------------------------------------------------


-- ─── 1. The proposal queue ──────────────────────────────────────────────────────────────────────────────────────
-- One row = one photo proposed for one item. `position` 0 is the cover, 1 and 2 are the two allowed extras: board 4
-- (g) allows at most THREE per item, which the CHECK plus the partial unique index below enforce in the database
-- rather than in a comment. `item_id` is the target row's own id (or "{city}/{area_slug}" for an area cover); the
-- column stays text because the five kinds do not share one key type, and there is deliberately NO foreign key: the
-- publish step re-resolves the item, and an item that has gone is shown to the gate as gone rather than cascading a
-- reviewer's decision away with it.

CREATE TABLE IF NOT EXISTS photo_proposals (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_kind          text NOT NULL
                     CHECK (item_kind IN ('city_event', 'partner_event_venue', 'gem', 'area_cover', 'ready_made')),
  item_id            text NOT NULL,
  -- Display snapshot taken when the proposal is written, so the review gate can name the item it is judging without a
  -- join per kind (the same "display cache at save time" the saved shelf uses). NOT money, access or identity.
  item_label         text NOT NULL,
  position           integer NOT NULL CHECK (position BETWEEN 0 AND 2),
  image_url          text NOT NULL,
  width              integer CHECK (width IS NULL OR width > 0),
  height             integer CHECK (height IS NULL OR height > 0),
  source             text NOT NULL CHECK (source IN ('wikimedia', 'unsplash')),
  source_url         text NOT NULL,
  author             text NOT NULL,
  author_url         text,
  licence            text NOT NULL,
  licence_url        text,
  download_location  text,
  shows              text NOT NULL,
  match              text NOT NULL CHECK (match IN ('place', 'venue', 'same_event_earlier_year')),
  flags              text[] NOT NULL DEFAULT '{}'::text[]
                     CHECK (flags <@ ARRAY['people_in_frame', 'possible_artwork_or_logo', 'used_on_another_item']::text[]),
  status             text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'rejected')),
  reject_reason      text,
  proposed_by_run_id uuid REFERENCES market_builds(id) ON DELETE SET NULL,
  proposed_stage     text,
  proposed_at        timestamptz NOT NULL DEFAULT now(),
  approved_by        text,
  approved_at        timestamptz,
  -- Set once the publish step has copied the row into the item's own table, so a re-run cannot double-copy it.
  published_at       timestamptz,
  -- Board 4 (d): a partner event's researched photo may only be the VENUE. Structural, so it cannot be argued with.
  CONSTRAINT photo_proposals_partner_event_venue_only
    CHECK (item_kind <> 'partner_event_venue' OR match = 'venue'),
  -- Unsplash's API asks for the download trigger to be called when a photo is put to use; without it, no row.
  CONSTRAINT photo_proposals_unsplash_download_location
    CHECK (source <> 'unsplash' OR download_location IS NOT NULL),
  -- An approved row names its human approver (flow step E: the agent cannot approve, and cannot write approved by).
  CONSTRAINT photo_proposals_approved_names_approver
    CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  -- A rejection carries one reason (board 4 (h): reject takes one reason).
  CONSTRAINT photo_proposals_rejected_names_reason
    CHECK (status <> 'rejected' OR reject_reason IS NOT NULL),
  -- Nobody may stamp approval onto a photo that is still merely proposed.
  CONSTRAINT photo_proposals_proposed_is_unapproved
    CHECK (status <> 'proposed' OR (approved_by IS NULL AND approved_at IS NULL))
);

-- The gate's own read: "is any photo still proposed?" (flow step E).
CREATE INDEX IF NOT EXISTS photo_proposals_pending_idx
  ON photo_proposals (status) WHERE status = 'proposed';

-- An item's queue, in slot order.
CREATE INDEX IF NOT EXISTS photo_proposals_item_idx
  ON photo_proposals (item_kind, item_id, position);

-- AT MOST THREE LIVE PHOTOS PER ITEM (board 4 (g)). Rejected rows keep their position and free the slot, so the one
-- permitted replacement can take it again while the rejection history stays on disk.
CREATE UNIQUE INDEX IF NOT EXISTS photo_proposals_item_slot_uniq
  ON photo_proposals (item_kind, item_id, position) WHERE status IN ('proposed', 'approved');

-- THE SAME FILE MAY NOT BE ON, OR PROPOSED FOR, TWO ITEMS (flow step C.4). A rejected row releases the file.
CREATE UNIQUE INDEX IF NOT EXISTS photo_proposals_file_uniq
  ON photo_proposals (source, source_url) WHERE status <> 'rejected';

CREATE INDEX IF NOT EXISTS photo_proposals_run_idx
  ON photo_proposals (proposed_by_run_id);


-- ─── 2. City events get a photo list, shaped like place_photos ──────────────────────────────────────────────────
-- The event's own single image and its five credit fields stay as the cover (nothing moved). These are the extras:
-- up to 8, so 9 with the cover (board 4 (g): the gallery holds up to 9).

CREATE TABLE IF NOT EXISTS city_event_photos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          varchar NOT NULL REFERENCES city_events(id) ON DELETE CASCADE,
  position          integer NOT NULL CHECK (position BETWEEN 0 AND 7),
  image_url         text NOT NULL,
  source            text NOT NULL CHECK (source IN ('ours', 'wikimedia', 'unsplash')),
  source_url        text,
  author            text,
  author_url        text,
  licence           text,
  licence_url       text,
  download_location text,
  width             integer CHECK (width IS NULL OR width > 0),
  height            integer CHECK (height IS NULL OR height > 0),
  approved_by       text,
  approved_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT city_event_photos_event_position_uniq UNIQUE (event_id, position)
);


-- ─── 3. place_photos: the same fields, so one credit line serves every view ─────────────────────────────────────
-- EXISTING TABLES TAKE NULLABLE COLUMNS WITH NO CHECK (publish-trap posture): `attribution` stays the author display,
-- and these are the links and approval facts the shared credit line needs. No backfill: an old row keeps NULLs and
-- draws the credit it draws today.

ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS author_url text;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS licence_url text;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS download_location text;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS width integer;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS height integer;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS approved_by text;
ALTER TABLE place_photos ADD COLUMN IF NOT EXISTS approved_at timestamptz;

-- And it may now hold an Unsplash file, so the stored source vocabulary widens by one value. App-enforced (see
-- shared/place-photos.ts, STORED_PHOTO_SOURCES, which gains "unsplash" in the same build); no CHECK is added over an
-- existing column that already holds rows.


-- ─── 4. City events: the cover's two missing credit LINKS ───────────────────────────────────────────────────────
-- image_path, image_author, image_author_url, image_license, image_source and image_download_location already exist
-- (migration 458). A credit line needs the file page and the licence deed as links too; neither is stored today.
-- The cover's own URL and fields are otherwise untouched.

ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_source_url text;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_licence_url text;


-- ─── 5. Ready-made heroes: the same separate credit fields ──────────────────────────────────────────────────────
-- hero_image_url exists. Its credit lives in hero_image_meta (jsonb: unsplashId, photographer, profileUrl,
-- downloadLocation) which is a loose blob and cannot draw the shared line. The separate fields are added beside it;
-- hero_image_meta KEEPS the Unsplash download_location (that is what the publish step calls) and its photographer /
-- profileUrl are superseded for display. No backfill: an old hero keeps its meta and draws what it draws today.

ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS hero_image_author text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS hero_image_author_url text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS hero_image_licence text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS hero_image_licence_url text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS hero_image_source text;
ALTER TABLE ready_made_trips ADD COLUMN IF NOT EXISTS hero_image_source_url text;


-- ─── 6. Experts get their own photo list (own uploads, no credit) ───────────────────────────────────────────────
-- Board 4 (i). `image_key` is the object key inside the ONE private bucket (`expert/<userId>/<32hex>.<ext>`), not a
-- full URL: the proxy route derives the address, so a stored key cannot drift from where the bytes actually are.
-- NO credit columns and no proposal step: the content agent never sources an expert's photos (board 4 (d)).
-- `moderated_at` is the hook the separate moderation decision needs; NULL today means "not reviewed by us", which is
-- the truth for every upload until that decision is made.

CREATE TABLE IF NOT EXISTS expert_photos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  expert_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  position       integer NOT NULL CHECK (position BETWEEN 0 AND 7),
  image_key      text NOT NULL,
  uploaded_at    timestamptz NOT NULL DEFAULT now(),
  moderated_at   timestamptz,
  CONSTRAINT expert_photos_expert_position_uniq UNIQUE (expert_user_id, position)
);


-- ─── 7. Items the agent searched and did NOT find a licensed photo for ─────────────────────────────────────────
-- The gate shows "{n} items with no licensed photo" (S9) and does NOT hold on them, while a run that ran short of
-- budget records "not searched" (flow section 3). Those are two different verdicts and neither is a photo, so they
-- live here rather than as a fake queue row.

CREATE TABLE IF NOT EXISTS photo_source_outcomes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_kind  text NOT NULL
             CHECK (item_kind IN ('city_event', 'partner_event_venue', 'gem', 'area_cover', 'ready_made')),
  item_id    text NOT NULL,
  run_id     uuid REFERENCES market_builds(id) ON DELETE CASCADE,
  outcome    text NOT NULL CHECK (outcome IN ('no_licensed_photo_found', 'not_searched')),
  note       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT photo_source_outcomes_run_item_uniq UNIQUE (run_id, item_kind, item_id)
);

CREATE INDEX IF NOT EXISTS photo_source_outcomes_item_idx
  ON photo_source_outcomes (item_kind, item_id);

CREATE INDEX IF NOT EXISTS photo_source_outcomes_run_idx
  ON photo_source_outcomes (run_id, outcome);
