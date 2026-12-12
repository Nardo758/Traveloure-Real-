-- 458_city_events_photo_credit.sql
-- Event card photography and the <=90-character card line. DATA-LESS schema only, additive and
-- idempotent: every column is NULLABLE with no DEFAULT and no CHECK. The credit is an author AND a
-- licence; NULL means no usable credit, so the card draws no photo. Local only until Leon approves.
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS card_line text;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_author text;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_author_url text;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_license text;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_source text;
ALTER TABLE city_events ADD COLUMN IF NOT EXISTS image_download_location text;
