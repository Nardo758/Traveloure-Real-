-- 461 - repair the stored area for the known misfiled rows. Area data only, by id.
-- The Kurama & Kibune neighbourhood already exists in this database; the INSERT is a no-op there
-- and provides the row on a fresh local database. Its centroid is the OpenStreetMap midpoint of
-- Kurama-dera (35.1178737, 135.7706520) and Kibune Shrine (35.1286595, 135.7650324):
-- 35.1233, 135.7678. Idempotent; no other column changes.

INSERT INTO city_neighborhoods (id, city, country, name, slug, centroid_lat, centroid_lng, radius_km)
VALUES ('kyoto-nb-kurama-kibune', 'Kyoto', 'Japan', 'Kurama & Kibune', 'kurama-kibune', 35.1233, 135.7678, 0.80)
ON CONFLICT (id) DO NOTHING;

UPDATE travel_pulse_hidden_gems
SET neighborhood = 'kurama-kibune'
WHERE id IN (
  '7c98100a-b216-4a79-abdb-2d21a7486b8d', -- Kibune
  '42c4d996-53e2-4757-bf7e-b6970d5e67f7', -- Kibune Shrine
  'dff8c6dd-22d3-41b1-899c-35482ae9f774'  -- Kurama-dera Temple
)
AND neighborhood IS DISTINCT FROM 'kurama-kibune';

UPDATE travel_pulse_hidden_gems
SET neighborhood = 'higashiyama'
WHERE id = '3a969b0c-4135-4ca9-a23c-4b5ef8599822' -- Yasaka Pagoda southern lane
  AND neighborhood IS DISTINCT FROM 'higashiyama';

UPDATE city_events
SET neighbourhood_id = (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'ginkaku-ji-philosophers-path' LIMIT 1)
WHERE id = 'kyoto-ev-eikando-autumn-night-2026'
  AND neighbourhood_id IS DISTINCT FROM (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'ginkaku-ji-philosophers-path' LIMIT 1);

UPDATE city_events
SET neighbourhood_id = (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'higashiyama' LIMIT 1)
WHERE id IN (
  'kyoto-ev-chionin-autumn-lightup-2026',
  'kyoto-ev-chionin-new-years-eve-bell-2026'
)
AND neighbourhood_id IS DISTINCT FROM (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'higashiyama' LIMIT 1);
