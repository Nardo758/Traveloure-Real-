-- 461 - assign the known null-area Kyoto cards to their area. Data only, by id.
-- The Kurama & Kibune neighbourhood exists locally; this INSERT provides it on a fresh database.
-- Its centroid is the OpenStreetMap midpoint of Kurama-dera (35.1178737, 135.7706520) and
-- Kibune Shrine (35.1286595, 135.7650324): 35.1233, 135.7678.
-- city_events has no area text column; it carries neighbourhood_id, so the event updates use the
-- neighbourhood FK resolved by slug. Idempotent; nothing else changes.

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

UPDATE travel_pulse_hidden_gems
SET neighborhood = 'ginkaku-ji-philosophers-path'
WHERE id = '16d9d6a4-d9c4-46aa-bd19-ba4b5c1c2052' -- Philosopher's Path Canal in Autumn
  AND neighborhood IS DISTINCT FROM 'ginkaku-ji-philosophers-path';

UPDATE city_events
SET neighbourhood_id = (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'higashiyama' LIMIT 1)
WHERE id IN (
  'kyoto-ev-kodaiji-autumn-night-2026',       -- Autumn evenings at Kodai-ji
  'kyoto-ev-chionin-autumn-lightup-2026',     -- Chion-in lit for autumn
  'kyoto-ev-chionin-new-years-eve-bell-2026', -- New Year's Eve bell at Chion-in
  'kyoto-ev-minamiza-kaomise-2026'            -- Kaomise kabuki at Minamiza, Shijo-Ohashi, Higashiyama-ku
)
AND neighbourhood_id IS DISTINCT FROM (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'higashiyama' LIMIT 1);

UPDATE city_events
SET neighbourhood_id = (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'ginkaku-ji-philosophers-path' LIMIT 1)
WHERE id = 'kyoto-ev-eikando-autumn-night-2026' -- Eikando open on autumn evenings
  AND neighbourhood_id IS DISTINCT FROM (SELECT id FROM city_neighborhoods WHERE city = 'Kyoto' AND slug = 'ginkaku-ji-philosophers-path' LIMIT 1);
