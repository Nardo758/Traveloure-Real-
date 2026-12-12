-- 465 (Market Builder P3): one profile per market, with the market's own timezone and fallback label.
-- Parity seed: the eight MARKET_TIMEZONES markets. Kyoto is live; the other seven are building and
-- have no builder content yet. No descriptions. Additive, re-runnable.

CREATE TABLE IF NOT EXISTS market_profiles (
  market_slug text PRIMARY KEY,
  city text NOT NULL,
  country text NOT NULL,
  time_zone text NOT NULL,
  fallback_area_label text,
  description text,
  status text NOT NULL DEFAULT 'building',
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT market_profiles_status_check CHECK (status IN ('building', 'preview', 'live', 'held'))
);

INSERT INTO market_profiles (market_slug, city, country, time_zone, fallback_area_label, description, status)
VALUES
  ('kyoto', 'Kyoto', 'Japan', 'Asia/Tokyo', NULL, NULL, 'live'),
  ('goa', 'Goa', 'India', 'Asia/Kolkata', NULL, NULL, 'building'),
  ('mumbai', 'Mumbai', 'India', 'Asia/Kolkata', NULL, NULL, 'building'),
  ('jaipur', 'Jaipur', 'India', 'Asia/Kolkata', NULL, NULL, 'building'),
  ('edinburgh', 'Edinburgh', 'United Kingdom', 'Europe/London', NULL, NULL, 'building'),
  ('porto', 'Porto', 'Portugal', 'Europe/Lisbon', NULL, NULL, 'building'),
  ('bogota', 'Bogota', 'Colombia', 'America/Bogota', NULL, NULL, 'building'),
  ('cartagena', 'Cartagena', 'Colombia', 'America/Bogota', NULL, NULL, 'building')
ON CONFLICT (market_slug) DO NOTHING;
