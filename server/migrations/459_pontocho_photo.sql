-- 459_pontocho_photo.sql
-- Leon, Dec 5 2026: the Pontocho gem's Commons cover and its exact credit, plus the title rename.
-- DATA ONLY, idempotent: the WHERE names the OLD title, so a second run matches 0 rows.
-- Nothing is deleted; no other row is touched.
UPDATE travel_pulse_hidden_gems
SET place_name = 'Pontocho Alley Stroll',
    image_url = 'https://upload.wikimedia.org/wikipedia/commons/7/7f/Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg',
    image_credit = 'Photo: Smiley.toerist / CC BY-SA 4.0, via Wikimedia Commons. Source: https://commons.wikimedia.org/wiki/File:Backstreet_with_restaurants_on_the_westside_of_the_Kamo_river_in_Kyoto_2.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
WHERE lower(city) = 'kyoto'
  AND place_name = 'Pontocho Alley Evening Stroll';
