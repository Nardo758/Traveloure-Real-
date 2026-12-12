-- 484 - adaptive AI planner fields (board-adaptive-ai-planner D2 and D5).
-- Additive only: three nullable columns. No DEFAULT, no CHECK, no index, no FK, no backfill. Idempotent.
-- All three are declared in shared/schema.ts in the same commit (deploy-push durability rule).

-- D2. Area anchor: the neighbourhood a plan is built around.
-- Holds a city_neighborhoods.id. No FK (new column on an existing table); the app checks the row
-- exists and belongs to the plan's city when it is set. NULL = no area anchor.
-- Server-set only: left out of the trip body allowlist, like market_slug and timezone.
ALTER TABLE trips
  ADD COLUMN IF NOT EXISTS anchor_neighborhood_id varchar;

-- D5. Where a stop the AI planner added came from.
-- source_kind: 'catalog' | 'indexed_site' | 'google'. App-enforced value set, no CHECK.
-- source_label: the indexed site's name when source_kind = 'indexed_site'; NULL otherwise.
-- NULL source_kind = not added by the planner, or added before this column. Never read as a source.
-- Server-stamped only: left out of the item body schema and stripped in storage.
ALTER TABLE itinerary_items
  ADD COLUMN IF NOT EXISTS source_kind varchar(20);

ALTER TABLE itinerary_items
  ADD COLUMN IF NOT EXISTS source_label varchar(120);
