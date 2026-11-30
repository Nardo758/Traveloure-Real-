-- 449_momentum_unsplash_photos.sql
-- Momentum rail photos (ledger `2026-11-30-momentum-unsplash`): all 21 travel_pulse_cities rows touched by
-- 448 move from Wikimedia Commons to a daytime Unsplash photo under the Unsplash License.
-- DATA ONLY, IDEMPOTENT. Each statement sets image_url + thumbnail_url and NOTHING else; no INSERT, no other
-- column, no credit column (the credit lives in shared/city-photos.ts, keyed by city slug).
-- Keyed by city_name; a name that matches no row updates nothing and raises nothing.
-- Every image was looked at before it went in: landscape, daylight/golden hour, recognisable city, no night,
-- no people as subject, no text/logos. Expected rowcount per statement: 1 where the city exists, else 0.

-- Bali â€” Niklas Weiss â€” Tegallalang rice terraces and palms â€” https://unsplash.com/photos/rice-terraces-in-tegelalang-bali--2WlTWZLnRc
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1555400038-63f5ba517a47?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1555400038-63f5ba517a47?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Bali';

-- Bangkok â€” Anantachai Saothong â€” Wat Arun above the Chao Phraya â€” https://unsplash.com/photos/wat-arun-temple-in-bangkok-0DKDTSFBXc8
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1613672803979-a6edfc5a179b?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1613672803979-a6edfc5a179b?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Bangkok';

-- Barcelona â€” Yevgeniya Tyumina â€” Park Guell tower and the city grid â€” https://unsplash.com/photos/park-guell-with-a-tall-tower-2xomU4SF8Ck
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1657705737451-85fd2bc9a90e?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1657705737451-85fd2bc9a90e?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Barcelona';

-- Cartagena â€” Carlos Sarmiento â€” Torre del Reloj and the old-town wall â€” https://unsplash.com/photos/yellow-historic-clock-tower-in-a-sunny-plaza-oY-wv4XitLY
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1767743364534-15bf2ea67781?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1767743364534-15bf2ea67781?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Cartagena';

-- Cape Town â€” Peter Burdon â€” Table Mountain over the city bowl â€” https://unsplash.com/photos/white-and-brown-buildings-on-brown-mountain-near-body-of-water-during-daytime-F1po0flco3k
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1626894169601-482d26b23f35?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1626894169601-482d26b23f35?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Cape Town';

-- Edinburgh â€” Ben Guerin â€” Edinburgh Castle on Castle Rock â€” https://unsplash.com/photos/brown-concrete-castle-at-daytime-Y96OcAtUWw0
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1557096002-7f215e6b5dcf?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1557096002-7f215e6b5dcf?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Edinburgh';

-- Goa â€” Rohit Sardar â€” Palm headland over a Goa cove â€” https://unsplash.com/photos/a-view-of-the-ocean-from-a-hill-KBLmUT-2WJo
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1713777072955-f9e9d0657df4?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1713777072955-f9e9d0657df4?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Goa';

-- Jaipur â€” Roberto Reposo â€” Hawa Mahal facade in afternoon light â€” https://unsplash.com/photos/hawa-mahal-india-LgQoL6eOdHs
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1578999935853-4ec5fa6c1f60?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1578999935853-4ec5fa6c1f60?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Jaipur';

-- Lisbon â€” Aayush Gupta â€” Yellow tram in a historic Lisbon street â€” https://unsplash.com/photos/yellow-tram-in-historic-lisbon-street-ljhCEaHYWJ8
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1585208798174-6cedd86e019a?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Lisbon';

-- London â€” Charles Postiaux â€” Tower Bridge and the City skyline â€” https://unsplash.com/photos/tower-bridge-and-london-skyscrapers-Q6UehpkBSnQ
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1533929736458-ca588d08c8be?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1533929736458-ca588d08c8be?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'London';

-- Marrakech â€” Paul Macallan â€” Koutoubia minaret and the Atlas Mountains â€” https://unsplash.com/photos/koutoubia-mosque-minaret-in-marrakesh-CFKksjYRSQ8
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1597212618440-806262de4f6b?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1597212618440-806262de4f6b?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Marrakech';

-- Mumbai â€” Renzo D'souza â€” Gateway of India and the Taj Mahal Palace â€” https://unsplash.com/photos/gateway-of-india-and-taj-mahal-MxabbMSLr_M
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1595658658481-d53d3f999875?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1595658658481-d53d3f999875?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Mumbai';

-- New York â€” Todd Quackenbush â€” Empire State Building above Midtown â€” https://unsplash.com/photos/empire-state-building-in-new-york-GMTx7uC6lNc
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1448317846460-907988886b33?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1448317846460-907988886b33?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'New York';

-- Kyoto â€” Darren Budiman â€” Kiyomizu-dera above the Kyoto skyline â€” https://unsplash.com/photos/a-tall-building-sitting-on-top-of-a-lush-green-hillside-sy48ommznWk
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1729864881494-d96345092845?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1729864881494-d96345092845?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Kyoto';

-- Porto â€” Shaun Donnelly â€” Ribeira waterfront and the Douro â€” https://unsplash.com/photos/aerial-view-of-city-buildings-during-daytime-iZvVvvltzXM
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1593296402448-ecf0742379d7?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1593296402448-ecf0742379d7?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Porto';

-- Paris â€” Chris Karidis â€” Eiffel Tower above the Seine â€” https://unsplash.com/photos/eiffel-tower-paris-france-nnzkZNYWHaU
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Paris';

-- Rome â€” Matteo del Piano â€” The Colosseum at golden hour â€” https://unsplash.com/photos/colosseum-in-rome-at-golden-hour-7Y015gklIDg
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1663143050642-69240b347b2b?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1663143050642-69240b347b2b?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Rome';

-- Sydney â€” Caleb â€” Opera House and Harbour Bridge â€” https://unsplash.com/photos/sydney-opera-house-near-body-of-water-during-daytime-JmuyB_LibRo
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1624138784614-87fd1b6528f8?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1624138784614-87fd1b6528f8?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Sydney';

-- BogotÃ¡ â€” Reza Madani â€” BogotÃ¡ city grid under the eastern hills â€” https://unsplash.com/photos/cityscape-with-dramatic-clouds-and-sunbeams-BIaxvcmyUK4
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1759375352933-c96abe2e4be7?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1759375352933-c96abe2e4be7?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'BogotÃ¡';

-- Tokyo â€” Ryoji Iwata â€” Tokyo Skytree framed by cherry blossoms â€” https://unsplash.com/photos/white-and-gray-concrete-tower-under-blue-sky-during-daytime-ztHc0NRbf9c
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1614932750312-440cdfc45fea?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1614932750312-440cdfc45fea?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Tokyo';

-- Dubai â€” David Rodrigo â€” Burj Khalifa above Downtown Dubai â€” https://unsplash.com/photos/burj-khalifa-and-highway-in-dubai-Fr6zexbmjmc
UPDATE travel_pulse_cities SET image_url = 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=1280&q=80', thumbnail_url = 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=640&q=80'
  WHERE city_name = 'Dubai';

