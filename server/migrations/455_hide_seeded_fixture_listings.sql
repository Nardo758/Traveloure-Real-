-- 455_hide_seeded_fixture_listings.sql
-- DATA-ONLY, IDEMPOTENT: pause every seeded fixture listing so /services can show
-- the honest empty state. No INSERT, DELETE or ALTER; approval_status is untouched.
-- Six seeder key families from main, with every exact key spelled below.
-- The UPDATE is a no-op once every matching row is already paused.
--
-- Ordering note: on a fresh CI database migrations run before the boot seeders, so
-- this statement updates 0 rows there; the seeders then insert the same fixtures
-- born active, exactly as they do today. That is why the dev/CI seed-dependent
-- Playwright specs are green without edits.

UPDATE provider_services ps
SET status = 'paused', updated_at = NOW()
WHERE ps.status = 'active'
  AND (
    -- (a) Phase D Kyoto vendors: all 9 reserved demo emails.
    ps.user_id IN (
      SELECT u.id FROM users u
      WHERE lower(u.email) IN (
      'kyoto-bridal@traveloure.test',
      'kyoto-ceremony@traveloure.test',
      'kyoto-florals@traveloure.test',
      'kyoto-wedding-photo@traveloure.test',
      'kyoto-music@traveloure.test',
      'kyoto-corporate-retreats@traveloure.test',
      'kyoto-teambuilding@traveloure.test',
      'kyoto-interpreter@traveloure.test',
      'kyoto-exec-transport@traveloure.test'
      )
    )
    -- (b) Landing hero demos: all 8 fixed service ids.
    OR ps.id IN (
      'landing-hero-demo-kyoto-service',
      'landing-hero-demo-goa-service',
      'landing-hero-demo-mumbai-service',
      'landing-hero-demo-jaipur-service',
      'landing-hero-demo-edinburgh-service',
      'landing-hero-demo-porto-service',
      'landing-hero-demo-bogota-service',
      'landing-hero-demo-cartagena-service'
    )
    -- (c) Dev fixtures: three fixed ids, or the two exact fixture names under the seed provenance.
    OR ps.id IN (
      'dev-sofia-service-1',
      'dev-sofia-service-2',
      'dev-sofia-service-3'
    )
    OR (ps.created_via = 'seed' AND ps.service_name IN (
      'Kyoto Booking Concierge (dev fixture)',
      'Kyoto Private Photo Session — by quote (dev fixture)'
    ))
    -- (d) Phase 4 Kyoto fill: the demo provider's six exact names, seed provenance only.
    OR (
      ps.user_id = '111b71d2-466c-45d6-9ffb-841fc2a92525'
      AND ps.created_via = 'seed'
      AND ps.service_name IN (
      'Gion Walking Tour with Photographer',
      'Temple Meditation Session',
      'Arashiyama Bamboo & Tea Ceremony',
      'Pontocho Riverside Dining Reservation Service',
      'Nishiki Market Food Tour',
      'Fushimi Sake Brewery Tour'
      )
    )
    -- (e) Beta expert services: all 15 beta emails and all 31 exact names.
    OR (
      ps.user_id IN (
        SELECT u.id FROM users u
        WHERE lower(u.email) IN (
        'ahmed.hassan@traveloure.com',
      'alexandre.beaumont@traveloure.com',
      'amelie.dubois@traveloure.com',
      'carlos.rivera@traveloure.com',
      'erik.andersen@traveloure.com',
      'gabriela.santos@traveloure.com',
      'james.wilson@traveloure.com',
      'lucia.mendoza@traveloure.com',
      'made.wirawan@traveloure.com',
      'marco.rossi@traveloure.com',
      'maya.chen@traveloure.com',
      'sarah.mitchell@traveloure.com',
      'sofia.papadopoulos@traveloure.com',
      'victoria.ashford@traveloure.com',
      'yuki.tanaka@traveloure.com'
        )
      )
      AND ps.service_name IN (
      'Custom 7-Day Kyoto Cultural Immersion',
      'Tokyo Street Food Virtual Tour & Consultation',
      'Japan Photography Tour Planning',
      '10-Day Thailand Island Hopping Adventure',
      'Bangkok Street Food Map + Virtual Tour',
      'Budget Thailand: 2-Week Itinerary Under $1000',
      '5-Day Bali Wellness Retreat Package',
      'Bali Spiritual Journey Consultation',
      'Romantic Paris Weekend Itinerary',
      'Paris Art & Museums Private Consultation',
      'Tuscany Food & Wine Tour (7 Days)',
      'Rome Food Tour Planning',
      'Greek Islands Romance: 5-Day Santorini Package',
      'Greece History & Archaeology Tour Planning',
      'Oaxaca Cultural Immersion Week',
      'Mexico Budget Travel Consultation',
      'Machu Picchu Trek: Inca Trail Experience',
      'Peru Adventure Planning Consultation',
      'NYC Like a Local: Weekend Itinerary',
      'NYC Food Scene Consultation',
      'Iceland Adventure Week: Northern Lights & Glaciers',
      'Iceland Photography Tour Planning',
      'Costa Rica Eco-Adventure: 10-Day Wildlife Tour',
      'Costa Rica Sustainable Travel Planning',
      'Luxury Europe: Bespoke 14-Day Journey',
      'Luxury Travel Consultation',
      'French Riviera Luxury Week',
      'Southeast Asia Budget Backpacking Guide',
      'Digital Nomad Setup Consultation',
      'Morocco Cultural Journey: 7-Day Tour',
      'Morocco Budget Travel Planning'
      )
    )
    -- (f) Mock provider services: all 8 exact names with the seed provenance.
    OR (ps.created_via = 'seed' AND ps.service_name IN (
      'Airport Pickup & Drop-off Service',
      'Private Photographer - 2 Hour Session',
      'Personal Concierge - Full Day',
      'Private Chef Dinner Experience',
      'Luggage Storage & Delivery',
      'Private City Tour with Local Guide',
      'Spa & Wellness Package',
      'Travel Planning Consultation'
    ))
  );
