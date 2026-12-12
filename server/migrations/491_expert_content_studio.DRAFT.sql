-- 491 (DRAFT, NOT APPLIED, NOT REGISTERED): the Content Studio's content store.
--
-- P0-11. THIS FILE IS A PROPOSAL. It is deliberately NOT listed in
-- server/migrations/migration-files.ts, so `runMigrations` never sees it and no database is
-- touched. Registering it is a schema decision, and CLAUDE.md names the decision-maker for those.
-- Rename it to `491_expert_content_studio.sql` and add it to the registry only on an approval
-- recorded on the PR.
--
-- WHY A NEW TABLE, having checked for an existing home first (the finding, stated so nobody has to
-- repeat the search):
--   * `local_knowledge_nuggets` is the Studio's OTHER half and already works end to end
--     (`/api/expert/knowledge-nuggets`). It holds a single insight tied to a city, with the LD 27
--     evidence columns on it. A travel guide with a cover image, tags and an Instagram caption is
--     not a nugget, and widening that table would put unscored marketing content inside the
--     evidence spine.
--   * `content_registry` is a registry ABOUT rows in other tables: `content_id` is NOT NULL and is
--     documented as "ID in the source table". Using it as the store itself would mean writing a
--     `content_id` that points at nothing.
--   * `influencer_curated_content` is the closest shape but a different product: it is keyed on
--     `influencer_id`, and its subject is content published ELSEWHERE (`platform`,
--     `external_url`). Its only writer anywhere in the repository is a beta seed script. Reusing it
--     would make an expert's own draft look like a link to someone else's post.
--   * `blog_posts` is the expert-signed editorial lane (LD 57), with its own byline gate, content
--     hash and signature. A Studio draft is not a signed post and must not enter that lifecycle.
-- So there is no table and no endpoint behind the Studio's content library today. That is why the
-- page holds an empty list and says out loud that nothing is saved.
--
-- SHAPE RULES this follows, all of them the house posture:
--   * ONE new table, born empty. No existing table is changed, so the deploy push has nothing to
--     drop and nothing to fail on (CLAUDE.md, the publish-trap rule).
--   * NO CHECK and NO DEFAULT on `status` or `content_type`: the value sets are app-enforced
--     (migrations 181/195/273 posture), so adding a type later is a code change and not a publish
--     trap.
--   * NO backfill and no data. There is nothing to carry over: nothing has ever been saved.
--   * Two plain indexes, both on this same new table.
--   * It must be DECLARED in shared/schema.ts in the SAME change that registers it, or the deploy
--     push drops it and the stamped migration never recreates it.
--
-- WHAT IS DELIBERATELY NOT IN IT, and each absence is a decision somebody has to take:
--   * NO view or like counters. The Studio's stat cards read those today; a counter column with no
--     writer is a number that reads as zero engagement rather than as "not measured" (CLAUDE.md
--     13). Measurement belongs to `content_analytics` / `content_impressions`, through whatever
--     rail is ratified for it, not to a column this lane invents.
--   * NO publish/approval lifecycle beyond the three words the page already uses. Whether an
--     expert's guide is reviewed before it is public is a product ruling, not a column.
--   * NO public read. This store is the author's own; what a traveler sees is a separate lane.
--   * NO fee, rate, payout or identity column of any kind (CLAUDE.md 14 / 18 / 19).

CREATE TABLE IF NOT EXISTS expert_content_items (
  id                  varchar PRIMARY KEY,
  -- The author. A deleted account takes its own drafts with it.
  expert_user_id      varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- One of the Studio's content types (travel-guide, review, top-list, ...). App-enforced, no CHECK.
  content_type        varchar(40) NOT NULL,
  title               varchar(255) NOT NULL,
  description         text,
  -- Free text as the expert typed it. The server derives no city from it in this lane.
  destination         varchar(255),
  -- A URL the expert supplied, or the proxy-backed cover rail later. NULL = no cover.
  cover_image_url     text,
  -- The expert's own tags, as given. No taxonomy is implied and none is enforced.
  tags                jsonb,
  -- The Instagram caption and hashtags the publish rail already composes client-side today.
  instagram_caption   text,
  instagram_hashtags  text,
  -- draft | scheduled | published. App-enforced, no CHECK, no DEFAULT: a row says what it is.
  status              varchar(16) NOT NULL,
  -- When the expert asked for it to go out. NULL = not scheduled, which is not "now".
  scheduled_for       timestamp,
  -- Stamped only when something was actually published. NULL = never published.
  published_at        timestamp,
  -- The Instagram post this became, when the existing publish rail returned one. NULL = not posted.
  instagram_post_id   varchar(64),
  created_at          timestamp DEFAULT now(),
  updated_at          timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expert_content_items_expert
  ON expert_content_items (expert_user_id);

CREATE INDEX IF NOT EXISTS idx_expert_content_items_expert_status
  ON expert_content_items (expert_user_id, status);
