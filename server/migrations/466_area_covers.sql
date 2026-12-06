-- 466 (Market Builder P3): per-area cover rows. The seven Kyoto covers are the parity seed,
-- copied from client/src/lib/recruit-anchor-covers.ts. approved_by/approved_on stay NULL.
-- Additive, re-runnable.

CREATE TABLE IF NOT EXISTS area_covers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city text NOT NULL,
  area_slug text NOT NULL,
  url text NOT NULL,
  author text NOT NULL,
  author_url text NOT NULL,
  source_url text NOT NULL,
  licence text NOT NULL,
  licence_url text NOT NULL,
  credit_author text NOT NULL,
  credit_prefix text NOT NULL,
  credit_separator text NOT NULL,
  credit_licence text,
  credit_suffix text NOT NULL,
  unsplash_download_location text,
  approved_by text,
  approved_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (city, area_slug)
);

INSERT INTO area_covers (
  city, area_slug, url, author, author_url, source_url, licence, licence_url,
  credit_author, credit_prefix, credit_separator, credit_licence, credit_suffix,
  unsplash_download_location, approved_by, approved_on
) VALUES
  ('Kyoto', 'arashiyama', 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6f/Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg/1920px-Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg', 'Hyougushi', 'https://www.flickr.com/photos/hyougushi/', 'https://commons.wikimedia.org/wiki/File:Togetsukyo_east_side_view_and_Arashiyama_by_Hyougushi.jpg', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0', 'Hyougushi from Arashiyama, Kyoto', 'Photo: ', ' / ', 'CC BY-SA 2.0', ', via Wikimedia Commons', NULL, NULL, NULL),
  ('Kyoto', 'fushimi', 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b4/Kyoto_Fushimi_Horikawa01s4592.jpg/1920px-Kyoto_Fushimi_Horikawa01s4592.jpg', '663highland', 'https://commons.wikimedia.org/wiki/User:663highland', 'https://commons.wikimedia.org/wiki/File:Kyoto_Fushimi_Horikawa01s4592.jpg', 'CC BY 2.5', 'https://creativecommons.org/licenses/by/2.5', '663highland', 'Photo: ', ' / ', 'CC BY 2.5', ', via Wikimedia Commons', NULL, NULL, NULL),
  ('Kyoto', 'ginkaku-ji-philosophers-path', 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9a/Path_of_Philosophy_%283613021118%29.jpg/1920px-Path_of_Philosophy_%283613021118%29.jpg', 'KimonBerlin', 'https://www.flickr.com/people/81943113@N00', 'https://commons.wikimedia.org/wiki/File:Path_of_Philosophy_(3613021118).jpg', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0', 'KimonBerlin', 'Photo: ', ' / ', 'CC BY-SA 2.0', ', via Wikimedia Commons', NULL, NULL, NULL),
  ('Kyoto', 'higashiyama', 'https://images.unsplash.com/photo-1780761424314-ba31d4cef72f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w4NTk5NjF8MHwxfHNlYXJjaHwzfHxLeW90byUyMEhpZ2FzaGl5YW1hJTIwc3RyZWV0JTIwcGVvcGxlJTIwa2ltb25vfGVufDF8MHx8fDE3OTYzODM5MDd8MA&ixlib=rb-4.1.0&q=80&w=1600', 'EMANUELE Ricciardi', 'https://unsplash.com/@manuricc2_kl?utm_source=traveloure&utm_medium=referral', 'https://unsplash.com/photos/people-walk-along-a-traditional-japanese-street-with-old-buildings-lVs5LCEDUZk?utm_source=traveloure&utm_medium=referral', 'Unsplash License', 'https://unsplash.com/license', 'EMANUELE Ricciardi', 'Photo by ', ' on ', 'Unsplash', '', 'https://api.unsplash.com/photos/lVs5LCEDUZk/download?ixid=M3w4NTk5NjF8MHwxfHNlYXJjaHwzfHxLeW90byUyMEhpZ2FzaGl5YW1hJTIwc3RyZWV0JTIwcGVvcGxlJTIwa2ltb25vfGVufDF8MHx8fDE3OTYzODM5MDd8MA', NULL, NULL),
  ('Kyoto', 'kawaramachi-sanjo', 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/85/%E4%B8%89%E6%9D%A1%E5%A4%A7%E6%A9%8B_Sanjo_Ohashi_%2822402221530%29.jpg/1920px-%E4%B8%89%E6%9D%A1%E5%A4%A7%E6%A9%8B_Sanjo_Ohashi_%2822402221530%29.jpg', 'nobu3withfoxy', 'https://www.flickr.com/people/62164829@N03', 'https://commons.wikimedia.org/wiki/File:%E4%B8%89%E6%9D%A1%E5%A4%A7%E6%A9%8B_Sanjo_Ohashi_(22402221530).jpg', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0', 'nobu3withfoxy from Iga, Mie, Japan', 'Photo: ', ' / ', 'CC BY 2.0', ', via Wikimedia Commons', NULL, NULL, NULL),
  ('Kyoto', 'kurama-kibune', 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/%E9%9E%8D%E9%A6%AC%E5%AF%BA_Kurama_Temple_%2855081975762%29.jpg/1920px-%E9%9E%8D%E9%A6%AC%E5%AF%BA_Kurama_Temple_%2855081975762%29.jpg', 'nagi usano', 'https://www.flickr.com/people/cafetricot/', 'https://commons.wikimedia.org/wiki/File:%E9%9E%8D%E9%A6%AC%E5%AF%BA_Kurama_Temple_(55081975762).jpg', 'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0', 'nagi usano', 'Photo: ', ' / ', 'CC BY 4.0', ', via Wikimedia Commons', NULL, NULL, NULL),
  ('Kyoto', 'pontocho', 'https://images.unsplash.com/photo-1758781929323-7c1b1dd380cb?auto=format&fit=crop&w=1600&q=80', 'Thien Nguyen', 'https://unsplash.com/@th1ennguyen', 'https://unsplash.com/photos/4kXzahbiiJc', 'Unsplash License', 'https://unsplash.com/license', 'Thien Nguyen', '', ' / Unsplash, ', 'Unsplash License', '', NULL, NULL, NULL)
ON CONFLICT (city, area_slug) DO NOTHING;
