-- 451_momentum_city_tile_people.sql
-- Momentum rail photos, the people pass (ledger `2026-11-30-momentum-451-people-pass`).
-- All 21 travel_pulse_cities rows move to a landmark photo taken in daylight, with people in frame:
-- the rail's tiles are the one place a traveler sees a city before choosing it, and an empty
-- landscape (or a dusk/drone shot) reads as a stock plate, not a place someone is standing in.
-- DATA ONLY, IDEMPOTENT. Each statement sets image_url + thumbnail_url and NOTHING else; no
-- INSERT, no other column, no credit column (the credit lives in shared/city-photos.ts, keyed by
-- city slug). Keyed by city_name; a name that matches no row updates nothing and raises nothing.
-- Every image was looked at at full size and at tile size before it went in: a recognisable
-- landmark, people present in the frame, no text/logos, and every URL is images.unsplash.com so
-- `isAllowedMomentumPhoto` accepts it. Light is daylight; a few frames are late-afternoon or
-- overcast rather than high sun. On three tiles (Porto, Bogota, Dubai) the people read small at
-- tile scale: in frame and visible at full size, but not large at 320x160 — listed as such rather
-- than replaced with an emptier plate. Expected rowcount per statement: 1 where the city exists,
-- else 0.

-- Bali — Eyestetix Studio — people on beach shore during daytime — https://unsplash.com/photos/people-on-beach-shore-during-daytime-CRqFC5HohC8
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1624935851312-845758a99160?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1624935851312-845758a99160?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Bali';

-- Bangkok — bady abbas — person walking beside red and white bus — https://unsplash.com/photos/person-walking-beside-red-and-white-bus-1Bk8faB9sUM
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1566152704884-2610b8197648?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1566152704884-2610b8197648?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Bangkok';

-- Barcelona — Jeffrey Eisen — tourists among Park Guell's mosaic buildings — https://unsplash.com/photos/park-guell-buildings-in-barcelona-GPbn2G1fdMo
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1792768292559-ccb4cb7232d6?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1792768292559-ccb4cb7232d6?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Barcelona';

-- Cartagena — Carlos Sarmiento — Yellow historic clock tower in a sunny plaza — https://unsplash.com/photos/yellow-historic-clock-tower-in-a-sunny-plaza-oY-wv4XitLY
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1767743364534-15bf2ea67781?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1767743364534-15bf2ea67781?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Cartagena';

-- Cape Town — Sebastian Canaves — people walking on beach during daytime — https://unsplash.com/photos/people-walking-on-beach-during-daytime-FnrFx_UMebQ
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1580737123512-b720ac34049a?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1580737123512-b720ac34049a?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Cape Town';

-- Edinburgh — Filiz Elaerts — A group of people standing in front of a castle — https://unsplash.com/photos/a-group-of-people-standing-in-front-of-a-castle-7Vcmf7jIQ8c
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1731072214538-c09be14e9c5b?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1731072214538-c09be14e9c5b?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Edinburgh';

-- Goa — KUSHAGRA DHALL — a group of people standing in front of a church — https://unsplash.com/photos/a-group-of-people-standing-in-front-of-a-church-VszTNEgLbDY
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1702799464735-42e7212111d6?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1702799464735-42e7212111d6?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Goa';

-- Jaipur — Annie Spratt — people in front of temple — https://unsplash.com/photos/people-in-front-of-temple-0LxvOyRKwWU
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1524305177441-6a6eb357261e?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1524305177441-6a6eb357261e?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Jaipur';

-- Lisbon — Aayush Gupta — A yellow tram traveling through a street lined with historic buildings in Lisbon, Portugal — https://unsplash.com/photos/yellow-tram-in-historic-lisbon-street-ljhCEaHYWJ8
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Lisbon';

-- London — Johan Mouchet — photo of people walking on bridge — https://unsplash.com/photos/photo-of-people-walking-on-bridge-5qeFuSId3H0
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1473089855960-e16e88aa3bfd?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1473089855960-e16e88aa3bfd?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'London';

-- Marrakech — CALIN STAN — people walking on street during daytime — https://unsplash.com/photos/people-walking-on-street-during-daytime-7a_PHX91su8
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1587974928442-77dc3e0dba72?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1587974928442-77dc3e0dba72?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Marrakech';

-- Mumbai — Aksh Goel — a large group of people walking in front of a large stone building with Gateway of India in the background — https://unsplash.com/photos/a-large-group-of-people-walking-in-front-of-a-large-stone-building-with-gateway-of-india-in-the-background-lVjZ0eOzu_g
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1665651176838-921d35ded64b?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1665651176838-921d35ded64b?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Mumbai';

-- New York — Brandon Day — people walking on Brooklyn Bridge during daytime — https://unsplash.com/photos/people-walking-on-brooklyn-bridge-during-daytime-7_073cmtfEE
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1484249986871-8649d2efb1eb?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1484249986871-8649d2efb1eb?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'New York';

-- Kyoto — Michael Effendy — woman in white and red floral dress standing near red and brown temple during daytime — https://unsplash.com/photos/woman-in-white-and-red-floral-dress-standing-near-red-and-brown-temple-during-daytime-RGsrnKHqp7E
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1589035526958-bd6821aca8be?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1589035526958-bd6821aca8be?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Kyoto';

-- Porto — Rockwell branding agency — A view of a city with a bridge over the water — https://unsplash.com/photos/a-view-of-a-city-with-a-bridge-over-the-water-3trT1zA0iuU
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1720978036681-441ed2f3a14e?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1720978036681-441ed2f3a14e?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Porto';

-- Paris — Kirsten Drew — people gathering in front of Eiffel Tower — https://unsplash.com/photos/people-gathering-in-front-of-eiffel-tower--7XJZ4tHBZQ
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1564227230898-87086d5b04dc?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1564227230898-87086d5b04dc?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Paris';

-- Rome — Chris Czermak — The Trevi Fountain with ornate sculptures in a sunlit square in Rome, Italy — https://unsplash.com/photos/trevi-fountain-in-rome-gZKzBhsO6KY
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1529154036614-a60975f5c760?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1529154036614-a60975f5c760?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Rome';

-- Sydney — Vladimir Haltakov — people walking on beach near sydney opera house during daytime — https://unsplash.com/photos/people-walking-on-beach-near-sydney-opera-house-during-daytime-Nd7fuif0HNU
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1589138184711-cd29eedeed47?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1589138184711-cd29eedeed47?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Sydney';

-- Bogotá — Guzman Pixels — a group of people standing on top of a hill — https://unsplash.com/photos/a-group-of-people-standing-on-top-of-a-hill-c3zSBZl7YYE
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1700526032302-56d9d4f1fafd?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1700526032302-56d9d4f1fafd?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Bogotá';

-- Tokyo — Jezael Melgoza — group of people crossing at the pedestrian lane surrounded by buildings — https://unsplash.com/photos/group-of-people-crossing-at-the-pedestrian-lane-surrounded-by-buildings-fydgZecUkk0
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1532274804934-6572ef1581e9?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1532274804934-6572ef1581e9?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Tokyo';

-- Dubai — Noah Bikoro — people walking on the street near high rise buildings during daytime — https://unsplash.com/photos/people-walking-on-the-street-near-high-rise-buildings-during-daytime-XZSEqNQa120
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1617449512807-7401d38e5c29?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1617449512807-7401d38e5c29?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Dubai';
