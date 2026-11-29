-- 448_momentum_city_photos.sql
-- Momentum rail photos (ledger `2026-11-29-momentum-commons`): every city the home rail can draw gets one
-- Wikimedia Commons file, so the rail's `isAllowedOwnOrCommonsPhoto` gate passes. DATA ONLY, IDEMPOTENT.
-- Each statement sets image_url and thumbnail_url and NOTHING else; there is no INSERT and no other column.
-- The credit is NOT here: it lives in shared/city-photos.ts, keyed by city slug, and the API attaches it.
-- Keyed by city_name; a name that matches no row updates nothing and raises nothing.
-- Expected rowcount per statement: 1 where the city exists, else 0.

-- Bali — Davenbelle, Public domain — https://commons.wikimedia.org/wiki/File:Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg/1280px-Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg/1280px-Gunung_Kawi_Rice_Terrace_Tampaksiring_1.jpg'
  WHERE city_name = 'Bali';

-- Bangkok — Diliff, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Bangkok_skytrain_sunset.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f6/Bangkok_skytrain_sunset.jpg/1280px-Bangkok_skytrain_sunset.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f6/Bangkok_skytrain_sunset.jpg/1280px-Bangkok_skytrain_sunset.jpg'
  WHERE city_name = 'Bangkok';

-- Barcelona — Alvesgaspar, CC BY-SA 4.0 — https://commons.wikimedia.org/wiki/File:Sagrada_Familia_March_2015-10a.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/74/Sagrada_Familia_March_2015-10a.jpg/1280px-Sagrada_Familia_March_2015-10a.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/74/Sagrada_Familia_March_2015-10a.jpg/1280px-Sagrada_Familia_March_2015-10a.jpg'
  WHERE city_name = 'Barcelona';

-- Cartagena — Jean-Philippe Boulet, CC BY 3.0 — https://commons.wikimedia.org/wiki/File:Cartagena_de_Indias.JPG
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/28/Cartagena_de_Indias.JPG/1280px-Cartagena_de_Indias.JPG', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/28/Cartagena_de_Indias.JPG/1280px-Cartagena_de_Indias.JPG'
  WHERE city_name = 'Cartagena';

-- Cape Town — Matti Blume, CC BY-SA 4.0 — https://commons.wikimedia.org/wiki/File:Table_Mountain,_Cape_Town_(P1050222).jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cc/Table_Mountain%2C_Cape_Town_%28P1050222%29.jpg/1280px-Table_Mountain%2C_Cape_Town_%28P1050222%29.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cc/Table_Mountain%2C_Cape_Town_%28P1050222%29.jpg/1280px-Table_Mountain%2C_Cape_Town_%28P1050222%29.jpg'
  WHERE city_name = 'Cape Town';

-- Dubai — Imre Solt, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Dubai_Marina_Skyline_on_7_September_2007_Pict_1.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/9/9f/Dubai_Marina_Skyline_on_7_September_2007_Pict_1.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/9/9f/Dubai_Marina_Skyline_on_7_September_2007_Pict_1.jpg'
  WHERE city_name = 'Dubai';

-- Edinburgh — Saffron Blaze, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_Rock.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ef/Edinburgh_Castle_Rock.jpg/1280px-Edinburgh_Castle_Rock.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ef/Edinburgh_Castle_Rock.jpg/1280px-Edinburgh_Castle_Rock.jpg'
  WHERE city_name = 'Edinburgh';

-- Goa — Deepak Patil, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:At_Palolem_Beach_-_panoramio.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/ca/At_Palolem_Beach_-_panoramio.jpg/1280px-At_Palolem_Beach_-_panoramio.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/ca/At_Palolem_Beach_-_panoramio.jpg/1280px-At_Palolem_Beach_-_panoramio.jpg'
  WHERE city_name = 'Goa';

-- Jaipur — Jakub Hałun, CC BY-SA 4.0 — https://commons.wikimedia.org/wiki/File:20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg/1280px-20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg/1280px-20191218_Pa%C5%82ac_Wiatr%C3%B3w_w_Jaipurze_1129_9124.jpg'
  WHERE city_name = 'Jaipur';

-- Lisbon — Celtacorto, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:TRANVIA_ALFAMA_(Lisboa)Alfama.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2e/TRANVIA_ALFAMA_%28Lisboa%29Alfama.jpg/1280px-TRANVIA_ALFAMA_%28Lisboa%29Alfama.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/2e/TRANVIA_ALFAMA_%28Lisboa%29Alfama.jpg/1280px-TRANVIA_ALFAMA_%28Lisboa%29Alfama.jpg'
  WHERE city_name = 'Lisbon';

-- London — Martin Falbisoner, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Tower_Bridge_at_Night.JPG
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7a/Tower_Bridge_at_Night.JPG/1280px-Tower_Bridge_at_Night.JPG', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7a/Tower_Bridge_at_Night.JPG/1280px-Tower_Bridge_at_Night.JPG'
  WHERE city_name = 'London';

-- Marrakech — Jerzy Strzelecki, CC BY 3.0 — https://commons.wikimedia.org/wiki/File:Koutoubia_Mosque2(js).jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ec/Koutoubia_Mosque2%28js%29.jpg/1280px-Koutoubia_Mosque2%28js%29.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/ec/Koutoubia_Mosque2%28js%29.jpg/1280px-Koutoubia_Mosque2%28js%29.jpg'
  WHERE city_name = 'Marrakech';

-- Mumbai — Joe Ravi, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Gateway_Of_India.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b7/Gateway_Of_India.jpg/1280px-Gateway_Of_India.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b7/Gateway_Of_India.jpg/1280px-Gateway_Of_India.jpg'
  WHERE city_name = 'Mumbai';

-- New York — King of Hearts, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Lower_Manhattan_from_Jersey_City_July_2014_002.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3a/Lower_Manhattan_from_Jersey_City_July_2014_002.jpg/1280px-Lower_Manhattan_from_Jersey_City_July_2014_002.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3a/Lower_Manhattan_from_Jersey_City_July_2014_002.jpg/1280px-Lower_Manhattan_from_Jersey_City_July_2014_002.jpg'
  WHERE city_name = 'New York';

-- Kyoto — Martin Falbisoner, CC BY-SA 4.0 — https://commons.wikimedia.org/wiki/File:Kiyomizu-dera,_Kyoto,_November_2016_-01.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/Kiyomizu-dera%2C_Kyoto%2C_November_2016_-01.jpg/1280px-Kiyomizu-dera%2C_Kyoto%2C_November_2016_-01.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/Kiyomizu-dera%2C_Kyoto%2C_November_2016_-01.jpg/1280px-Kiyomizu-dera%2C_Kyoto%2C_November_2016_-01.jpg'
  WHERE city_name = 'Kyoto';

-- Porto — Matt Kieffer, CC BY-SA 2.0 — https://commons.wikimedia.org/wiki/File:Historic_buildings_along_the_Douro_River,_Porto_(26474227779).jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/29/Historic_buildings_along_the_Douro_River%2C_Porto_%2826474227779%29.jpg/1280px-Historic_buildings_along_the_Douro_River%2C_Porto_%2826474227779%29.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/29/Historic_buildings_along_the_Douro_River%2C_Porto_%2826474227779%29.jpg/1280px-Historic_buildings_along_the_Douro_River%2C_Porto_%2826474227779%29.jpg'
  WHERE city_name = 'Porto';

-- Paris — Jebulon, CC0 — https://commons.wikimedia.org/wiki/File:Sous_la_Tour_Eiffel_1.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bd/Sous_la_Tour_Eiffel_1.jpg/1280px-Sous_la_Tour_Eiffel_1.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bd/Sous_la_Tour_Eiffel_1.jpg/1280px-Sous_la_Tour_Eiffel_1.jpg'
  WHERE city_name = 'Paris';

-- Rome — Diliff, CC BY-SA 2.5 — https://commons.wikimedia.org/wiki/File:Colosseum_in_Rome,_Italy_-_April_2007.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/53/Colosseum_in_Rome%2C_Italy_-_April_2007.jpg/1280px-Colosseum_in_Rome%2C_Italy_-_April_2007.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/53/Colosseum_in_Rome%2C_Italy_-_April_2007.jpg/1280px-Colosseum_in_Rome%2C_Italy_-_April_2007.jpg'
  WHERE city_name = 'Rome';

-- Sydney — Bernard Gagnon, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Sydney_Opera_House_01.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Sydney_Opera_House_01.jpg/1280px-Sydney_Opera_House_01.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Sydney_Opera_House_01.jpg/1280px-Sydney_Opera_House_01.jpg'
  WHERE city_name = 'Sydney';

-- Tokyo — Andrew Currie, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Skytree_Tower_(219903671).jpeg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Skytree_Tower_%28219903671%29.jpeg/1280px-Skytree_Tower_%28219903671%29.jpeg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/33/Skytree_Tower_%28219903671%29.jpeg/1280px-Skytree_Tower_%28219903671%29.jpeg'
  WHERE city_name = 'Tokyo';

-- Bogotá — diego_cue, CC BY-SA 3.0 — https://commons.wikimedia.org/wiki/File:Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg
UPDATE travel_pulse_cities SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/04/Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg/1280px-Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg', thumbnail_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/04/Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg/1280px-Vistas_desde_Monserrate_-_Bogot%C3%A1_-_panoramio.jpg'
  WHERE city_name = 'Bogotá';
