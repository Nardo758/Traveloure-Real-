-- 446_kyoto_gem_photos.sql
-- Kyoto gem covers (ledger 2026-11-28-kyoto-gem-commons-covers): the Sheet's final rows applied to existing gems.
-- DATA ONLY, IDEMPOTENT. Every statement sets image_url and image_credit and NOTHING else; there is no INSERT and
-- no other column. The key is the Sheet's gem_id where it gives one; where it does not, the statement keys on
-- city + place_name instead (the 441 shape), because the Sheet carries no id for those rows. A key that matches no
-- row updates nothing and raises nothing, so a database without the row is untouched.
-- Expected rowcount per statement: 1 where the gem exists, else 0.

-- Arashiyama Bamboo Grove — replaced — key: id kyoto-gem-arashiyama-bamboo-grove — https://commons.wikimedia.org/wiki/File:Sagano_Bamboo_forest,_Kyoto,_20240818_1730_4584.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/26/Sagano_Bamboo_forest%2C_Kyoto%2C_20240818_1730_4584.jpg/960px-Sagano_Bamboo_forest%2C_Kyoto%2C_20240818_1730_4584.jpg', image_credit = 'Jakub Hałun / Wikimedia Commons, CC BY 4.0. Source: https://commons.wikimedia.org/wiki/File:Sagano_Bamboo_forest,_Kyoto,_20240818_1730_4584.jpg License: https://creativecommons.org/licenses/by/4.0/'
  WHERE id = 'kyoto-gem-arashiyama-bamboo-grove';

-- Ippodo Tea Kaboku Tearoom — swapped — key: id a914782b-b52f-491f-9b58-3bcb89671d04 — https://commons.wikimedia.org/wiki/File:Ippodo_tea_-_Kyoto_-_Dec_31_2021_various.jpeg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/75/Ippodo_tea_-_Kyoto_-_Dec_31_2021_various.jpeg/960px-Ippodo_tea_-_Kyoto_-_Dec_31_2021_various.jpeg', image_credit = 'Nesnad / Wikimedia Commons, CC BY 4.0. Source: https://commons.wikimedia.org/wiki/File:Ippodo_tea_-_Kyoto_-_Dec_31_2021_various.jpeg License: https://creativecommons.org/licenses/by/4.0/'
  WHERE id = 'a914782b-b52f-491f-9b58-3bcb89671d04';

-- Philosopher's Path Canal in Autumn — swapped — key: id 81368040-6301-40ff-9605-cf781ca0a173 — https://commons.wikimedia.org/wiki/File:Path_of_Philosophy_(2634780287).jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/87/Path_of_Philosophy_%282634780287%29.jpg/960px-Path_of_Philosophy_%282634780287%29.jpg', image_credit = 'Kimon Berlin / Wikimedia Commons, CC BY-SA 2.0. Source: https://commons.wikimedia.org/wiki/File:Path_of_Philosophy_(2634780287).jpg License: https://creativecommons.org/licenses/by-sa/2.0/'
  WHERE id = '81368040-6301-40ff-9605-cf781ca0a173';

-- Fushimi Inari Shrine — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Romon_Fushimi_Inari-taisha.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/Romon_Fushimi_Inari-taisha.jpg/960px-Romon_Fushimi_Inari-taisha.jpg', image_credit = 'Marco Almbauer / Wikimedia Commons, CC0. Source: https://commons.wikimedia.org/wiki/File:Romon_Fushimi_Inari-taisha.jpg License: https://creativecommons.org/publicdomain/zero/1.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Fushimi Inari Shrine';

-- Fushimi Inari Pre-Dawn Hike — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Torii_Gates_At_Fushimi_Inari_Taisha_(129796595).jpeg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/21/Torii_Gates_At_Fushimi_Inari_Taisha_%28129796595%29.jpeg/960px-Torii_Gates_At_Fushimi_Inari_Taisha_%28129796595%29.jpeg', image_credit = 'Ilya Grigorik / Wikimedia Commons, CC BY-SA 3.0. Source: https://commons.wikimedia.org/wiki/File:Torii_Gates_At_Fushimi_Inari_Taisha_(129796595).jpeg License: https://creativecommons.org/licenses/by-sa/3.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Fushimi Inari Pre-Dawn Hike';

-- Gion's old streets — new — key: id 4c80784d-079a-4228-8458-99c58e667e35 — https://commons.wikimedia.org/wiki/File:Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion,_perspective_effect_with_vanishing_point,_Kyoto,_Japan.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/25/Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg/960px-Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg', image_credit = 'Basile Morin / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion,_perspective_effect_with_vanishing_point,_Kyoto,_Japan.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = '4c80784d-079a-4228-8458-99c58e667e35';

-- Gion side streets — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion,_perspective_effect_with_vanishing_point,_Kyoto,_Japan.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/25/Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg/960px-Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg', image_credit = 'Basile Morin / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion,_perspective_effect_with_vanishing_point,_Kyoto,_Japan.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Gion side streets';

-- Hanami Koji Street — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:150124_Gion_Kyoto_Japan01s3.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/2/23/150124_Gion_Kyoto_Japan01s3.jpg/960px-150124_Gion_Kyoto_Japan01s3.jpg', image_credit = '663highland / Wikimedia Commons, CC BY 2.5. Source: https://commons.wikimedia.org/wiki/File:150124_Gion_Kyoto_Japan01s3.jpg License: https://creativecommons.org/licenses/by/2.5/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Hanami Koji Street';

-- Gion Corner (Gion-Kaburenjo) — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/b/b8/170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg/960px-170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg', image_credit = '663highland / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Gion Corner (Gion-Kaburenjo)';

-- Kibune — new — key: id 7c98100a-b216-4a79-abdb-2d21a7486b8d — https://commons.wikimedia.org/wiki/File:Kibune_Kawadoko01s5s4272.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/45/Kibune_Kawadoko01s5s4272.jpg/960px-Kibune_Kawadoko01s5s4272.jpg', image_credit = '663highland / Wikimedia Commons, CC BY 2.5. Source: https://commons.wikimedia.org/wiki/File:Kibune_Kawadoko01s5s4272.jpg License: https://creativecommons.org/licenses/by/2.5/'
  WHERE id = '7c98100a-b216-4a79-abdb-2d21a7486b8d';

-- Kibune Shrine — new — key: id 42c4d996-53e2-4757-bf7e-b6970d5e67f7 — https://commons.wikimedia.org/wiki/File:KTO2110-002_(51778435080).jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1b/KTO2110-002_%2851778435080%29.jpg/960px-KTO2110-002_%2851778435080%29.jpg', image_credit = 'nobu3withfoxy / Wikimedia Commons, CC BY 2.0. Source: https://commons.wikimedia.org/wiki/File:KTO2110-002_(51778435080).jpg License: https://creativecommons.org/licenses/by/2.0/'
  WHERE id = '42c4d996-53e2-4757-bf7e-b6970d5e67f7';

-- Kurama-dera Temple — new — key: id dff8c6dd-22d3-41b1-899c-35482ae9f774 — https://commons.wikimedia.org/wiki/File:Kurama-Dera_(Kyoto_Sakyo-ku)_Temple_hdsr_S5_9.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Kurama-Dera_%28Kyoto_Sakyo-ku%29_Temple_hdsr_S5_9.jpg/960px-Kurama-Dera_%28Kyoto_Sakyo-ku%29_Temple_hdsr_S5_9.jpg', image_credit = 'Hyppolyte de Saint-Rambert / Wikimedia Commons, CC BY 4.0. Source: https://commons.wikimedia.org/wiki/File:Kurama-Dera_(Kyoto_Sakyo-ku)_Temple_hdsr_S5_9.jpg License: https://creativecommons.org/licenses/by/4.0/'
  WHERE id = 'dff8c6dd-22d3-41b1-899c-35482ae9f774';

-- Kyoto Botanical Gardens — new — key: id 8bd1e29c-7539-4b5c-89b7-46ea62acd067 — https://commons.wikimedia.org/wiki/File:Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c9/Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg/960px-Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg', image_credit = 'Hyppolyte de Saint-Rambert / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = '8bd1e29c-7539-4b5c-89b7-46ea62acd067';

-- Nishiki Market — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Tsukemono_shop_by_collinox_in_Nishiki_Ichiba,_Kyoto.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg/960px-Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg', image_credit = 'collinox / Wikimedia Commons, CC BY 2.0. Source: https://commons.wikimedia.org/wiki/File:Tsukemono_shop_by_collinox_in_Nishiki_Ichiba,_Kyoto.jpg License: https://creativecommons.org/licenses/by/2.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Nishiki Market';

-- Nishiki Market alley stalls — new — key: id 1a0fccef-f7c6-4c5f-9c18-4effc25fb761 — https://commons.wikimedia.org/wiki/File:Tsukemono_shop_by_collinox_in_Nishiki_Ichiba,_Kyoto.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg/960px-Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg', image_credit = 'collinox / Wikimedia Commons, CC BY 2.0. Source: https://commons.wikimedia.org/wiki/File:Tsukemono_shop_by_collinox_in_Nishiki_Ichiba,_Kyoto.jpg License: https://creativecommons.org/licenses/by/2.0/'
  WHERE id = '1a0fccef-f7c6-4c5f-9c18-4effc25fb761';

-- Otagi Nenbutsu-ji Temple — new — key: id 13e7dd0e-198c-49f2-83a5-164dd57f16bc — https://commons.wikimedia.org/wiki/File:Otagi_Nenbutsu-ji_Temple.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Otagi_Nenbutsu-ji_Temple.jpg/960px-Otagi_Nenbutsu-ji_Temple.jpg', image_credit = 'Rturke / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Otagi_Nenbutsu-ji_Temple.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = '13e7dd0e-198c-49f2-83a5-164dd57f16bc';

-- Otagi Nenbutsu-ji — new — key: id dae4189d-1a81-4cc2-8fb4-01c561e20948 — https://commons.wikimedia.org/wiki/File:Otagi_Nenbutsu-ji_Temple.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Otagi_Nenbutsu-ji_Temple.jpg/960px-Otagi_Nenbutsu-ji_Temple.jpg', image_credit = 'Rturke / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Otagi_Nenbutsu-ji_Temple.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = 'dae4189d-1a81-4cc2-8fb4-01c561e20948';

-- Pontocho Alley Evening Stroll — new — key: id 2b9220e4-d220-4a83-94e3-25647cd0c269 — https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg/960px-Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg', image_credit = 'NevinThompson / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = '2b9220e4-d220-4a83-94e3-25647cd0c269';

-- Pontocho Alley — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg/960px-Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg', image_credit = 'NevinThompson / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Pontocho Alley';

-- Pontocho evening walk — new — key: id ee7a738d-a6e1-4637-a164-8ffe9997b58d — https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg/960px-Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg', image_credit = 'NevinThompson / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = 'ee7a738d-a6e1-4637-a164-8ffe9997b58d';

-- Sannenzaka & Ninenzaka — new — key: id 7859f685-dcf2-4873-b5ce-5670bb804108 — https://commons.wikimedia.org/wiki/File:Pedestrian_road_with_pavements_and_paper_umbrellas,_Higashiyama-ku,_Kyoto,_Japan,_early_morning.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/66/Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg/960px-Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg', image_credit = 'Basile Morin / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Pedestrian_road_with_pavements_and_paper_umbrellas,_Higashiyama-ku,_Kyoto,_Japan,_early_morning.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE id = '7859f685-dcf2-4873-b5ce-5670bb804108';

-- Sannenzaka Shopping Street — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Pedestrian_road_with_pavements_and_paper_umbrellas,_Higashiyama-ku,_Kyoto,_Japan,_early_morning.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/66/Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg/960px-Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg', image_credit = 'Basile Morin / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Pedestrian_road_with_pavements_and_paper_umbrellas,_Higashiyama-ku,_Kyoto,_Japan,_early_morning.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Sannenzaka Shopping Street';

-- Tetsugaku-no-Michi (Philosopher's Path) — new — key: id e26d6e5a-ea33-4171-b14d-7592dcd9f56d — https://commons.wikimedia.org/wiki/File:Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg/960px-Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg', image_credit = 'Gzzz / Wikimedia Commons, CC BY 4.0. Source: https://commons.wikimedia.org/wiki/File:Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg License: https://creativecommons.org/licenses/by/4.0/'
  WHERE id = 'e26d6e5a-ea33-4171-b14d-7592dcd9f56d';

-- Tofuku-ji Temple — new — key: id 64a234a9-5222-427b-8bd0-fd677fedca1f — https://commons.wikimedia.org/wiki/File:Tofukuji_Temple,_Sammon_(main_gate),_May_2017.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a5/Tofukuji_Temple%2C_Sammon_%28main_gate%29%2C_May_2017.jpg/960px-Tofukuji_Temple%2C_Sammon_%28main_gate%29%2C_May_2017.jpg', image_credit = 'Celuici / Wikimedia Commons, CC BY-SA 3.0. Source: https://commons.wikimedia.org/wiki/File:Tofukuji_Temple,_Sammon_(main_gate),_May_2017.jpg License: https://creativecommons.org/licenses/by-sa/3.0/'
  WHERE id = '64a234a9-5222-427b-8bd0-fd677fedca1f';

-- Tofuku-ji Temple during autumn — new — key: id 96f46949-3c3d-49cd-91c7-dd51b99f2cfb — https://commons.wikimedia.org/wiki/File:Tofuku-ji,_Kyoto_-_Tofukuji6598.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e7/Tofuku-ji%2C_Kyoto_-_Tofukuji6598.jpg/960px-Tofuku-ji%2C_Kyoto_-_Tofukuji6598.jpg', image_credit = 'lumoplank / Wikimedia Commons, CC0. Source: https://commons.wikimedia.org/wiki/File:Tofuku-ji,_Kyoto_-_Tofukuji6598.jpg License: https://creativecommons.org/publicdomain/zero/1.0/'
  WHERE id = '96f46949-3c3d-49cd-91c7-dd51b99f2cfb';

-- Togetsukyo Bridge — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Togetsu-ky%C5%8D_bridge_at_golden_hour,_Kyoto,_Japan.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/Togetsu-ky%C5%8D_bridge_at_golden_hour%2C_Kyoto%2C_Japan.jpg/960px-Togetsu-ky%C5%8D_bridge_at_golden_hour%2C_Kyoto%2C_Japan.jpg', image_credit = 'Basile Morin / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:Togetsu-ky%C5%8D_bridge_at_golden_hour,_Kyoto,_Japan.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Togetsukyo Bridge';

-- Yasaka Koshindo Temple — new — key: id 6e777567-a864-4f3a-b5a7-ef9481612dc3 — https://commons.wikimedia.org/wiki/File:Yasaka_Koshindo,_May_2017.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/Yasaka_Koshindo%2C_May_2017.jpg/960px-Yasaka_Koshindo%2C_May_2017.jpg', image_credit = 'Celuici / Wikimedia Commons, CC BY-SA 3.0. Source: https://commons.wikimedia.org/wiki/File:Yasaka_Koshindo,_May_2017.jpg License: https://creativecommons.org/licenses/by-sa/3.0/'
  WHERE id = '6e777567-a864-4f3a-b5a7-ef9481612dc3';

-- Kyoto Tower — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:Kyoto_Tower_low_angle_photo_2022-12-25.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Kyoto_Tower_low_angle_photo_2022-12-25.jpg/960px-Kyoto_Tower_low_angle_photo_2022-12-25.jpg', image_credit = 'Wei-Te Wong / Wikimedia Commons, CC BY-SA 2.0. Source: https://commons.wikimedia.org/wiki/File:Kyoto_Tower_low_angle_photo_2022-12-25.jpg License: https://creativecommons.org/licenses/by-sa/2.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Kyoto Tower';

-- Nishijin Textile Museum — new — key: place_name (the Sheet carries no id) — https://commons.wikimedia.org/wiki/File:%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg
UPDATE travel_pulse_hidden_gems SET image_url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg/960px-%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg', image_credit = 'Lundariokn45 / Wikimedia Commons, CC BY-SA 4.0. Source: https://commons.wikimedia.org/wiki/File:%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg License: https://creativecommons.org/licenses/by-sa/4.0/'
  WHERE city ILIKE 'kyoto' AND place_name = 'Nishijin Textile Museum';
