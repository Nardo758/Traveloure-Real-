-- 449_city_photo_tokyo.sql
-- Tokyo's momentum-rail photo (ledger `2026-11-30-city-photo-tokyo-dubai`): the daytime Skytree-from-Azumabashi
-- Commons file, so the tile draws a photo with its credit instead of the no-photo state 448 left it in.
-- DATA ONLY, IDEMPOTENT. Sets image_url and thumbnail_url and NOTHING else; no INSERT, no other column.
-- The credit is NOT here: it lives in shared/city-photos.ts, keyed by city slug, and the API attaches it.
-- DUBAI IS NOT IN THIS MIGRATION: no daytime exterior Commons candidate has passed review yet, so 448 left its
-- columns NULL on purpose and the tile stays a no-photo tile (#2135) until the follow-up lands.
-- Keyed by city_name; a name that matches no row updates nothing and raises nothing.
-- Expected rowcount: 1 where Tokyo exists, else 0.

-- Tokyo — そらみみ, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Azumabashi,_Sumida_across_Sumidagawa_River.JPG
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e1/Azumabashi%2C_Sumida_across_Sumidagawa_River.JPG/1920px-Azumabashi%2C_Sumida_across_Sumidagawa_River.JPG', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e1/Azumabashi%2C_Sumida_across_Sumidagawa_River.JPG/1920px-Azumabashi%2C_Sumida_across_Sumidagawa_River.JPG'
  WHERE city_name = 'Tokyo';
