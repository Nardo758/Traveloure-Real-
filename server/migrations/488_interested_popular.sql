-- 488_interested_popular.sql
-- "Interested" on feed events (board-interested-popular, rulings Q1 to Q10). SQL approved by Leon Dec 11 2026.
-- One NEW table, born empty. No ALTER on any existing table, no CHECK, no backfill. Idempotent.
-- The table and both indexes are declared in shared/schema.ts in the same commit (deploy-push rule).
-- The draft's index on itinerary_items is NOT here: ruling Q6 keeps counts to events in v1, so nothing reads it.

-- One person's "I'm interested" in one feed event. content_type values are checked in app code
-- (shared/content-interests.ts): 'city_event' (our own) and 'event' (a partner's). A row is deleted when the
-- person takes the mark back; there is no status column.
CREATE TABLE IF NOT EXISTS content_interests (
  id varchar PRIMARY KEY,
  user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_type varchar(20) NOT NULL,
  content_id varchar(255) NOT NULL,
  city_key varchar(100),
  created_at timestamp NOT NULL DEFAULT now()
);
-- One mark per person per event. Safe at publish: the table is created empty by this same file.
CREATE UNIQUE INDEX IF NOT EXISTS uq_content_interests_user_content
  ON content_interests (user_id, content_type, content_id);
-- The count on a card, and "who on my plans marked this".
CREATE INDEX IF NOT EXISTS idx_content_interests_content
  ON content_interests (content_type, content_id);
