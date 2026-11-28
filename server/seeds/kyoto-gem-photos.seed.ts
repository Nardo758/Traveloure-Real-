/**
 * Kyoto gem covers, the Sheet's final rows (ledger `2026-11-28-kyoto-gem-commons-covers`).
 *
 * The research Sheet "gem cover replacements 2026-11-28" names a Commons file, its author and its licence for
 * every Kyoto gem that was drawing no photo or an uncredited one. This module is the typed list, and migration
 * 446 is the SQL that applies the same rows to rows that already exist. The two are pinned equal by
 * `server/__tests__/kyoto-gem-photos.test.ts`.
 *
 * THE CREDIT IS `kyotoGemCredit`'s EXACT FORMAT — "{author} / Wikimedia Commons, {licence}. Source: {file page}
 * License: {licence URL}" — because that is what `compactCredit` (`client/src/lib/gem-photo-credit.ts`) parses.
 * No date is stored here: the "checked {date}" display belongs to the credit work on #2124, not to the seed.
 *
 * KEYING. The Sheet gives a `gem_id` for most rows and none for the rest. A row with an id is updated by id; a
 * row without one is updated by city + place_name, the shape migrations 437 and 441 already use. A key that
 * matches no row updates nothing and raises nothing.
 *
 * Kiyomizu-dera is not here and never will be: every image of that temple is blocked by the place-photo rule.
 */
import { and, eq, ilike } from "drizzle-orm";
import { db } from "../db";
import { travelPulseHiddenGems } from "@shared/schema";
import { kyotoGemCredit } from "@shared/kyoto-gem-photos";

export interface KyotoGemPhotoRow {
  /** The Sheet's id, or null when it carries none (the row is then keyed by place_name). */
  gemId: string | null;
  placeName: string;
  imageUrl: string;
  /** `kyotoGemCredit`'s exact string; never a hand-typed credit. */
  imageCredit: string;
}

export const KYOTO_GEM_PHOTOS: readonly KyotoGemPhotoRow[] = [
  {
    gemId: null,
    placeName: "Fushimi Inari Shrine",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c8/Romon_Fushimi_Inari-taisha.jpg/960px-Romon_Fushimi_Inari-taisha.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Marco Almbauer",
      licenseName: "CC0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Romon_Fushimi_Inari-taisha.jpg",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    }),
  },
  {
    gemId: "4c80784d-079a-4228-8458-99c58e667e35",
    placeName: "Gion's old streets",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/2/25/Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg/960px-Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Basile Morin",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion,_perspective_effect_with_vanishing_point,_Kyoto,_Japan.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Gion side streets",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/2/25/Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg/960px-Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion%2C_perspective_effect_with_vanishing_point%2C_Kyoto%2C_Japan.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Basile Morin",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Wooden_and_bamboo_facades_of_dwellings_with_sudare_in_a_cobbled_street_of_Gion,_perspective_effect_with_vanishing_point,_Kyoto,_Japan.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Hanami Koji Street",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/2/23/150124_Gion_Kyoto_Japan01s3.jpg/960px-150124_Gion_Kyoto_Japan01s3.jpg",
    imageCredit: kyotoGemCredit({
      artist: "663highland",
      licenseName: "CC BY 2.5",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:150124_Gion_Kyoto_Japan01s3.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/2.5/",
    }),
  },
  {
    gemId: null,
    placeName: "Gion Corner (Gion-Kaburenjo)",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b8/170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg/960px-170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg",
    imageCredit: kyotoGemCredit({
      artist: "663highland",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:170216_Gion_Kobu_Kaburenjo_Kyoto_Japan01s3.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: "7c98100a-b216-4a79-abdb-2d21a7486b8d",
    placeName: "Kibune",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/4/45/Kibune_Kawadoko01s5s4272.jpg/960px-Kibune_Kawadoko01s5s4272.jpg",
    imageCredit: kyotoGemCredit({
      artist: "663highland",
      licenseName: "CC BY 2.5",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Kibune_Kawadoko01s5s4272.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/2.5/",
    }),
  },
  {
    gemId: "42c4d996-53e2-4757-bf7e-b6970d5e67f7",
    placeName: "Kibune Shrine",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/1b/KTO2110-002_%2851778435080%29.jpg/960px-KTO2110-002_%2851778435080%29.jpg",
    imageCredit: kyotoGemCredit({
      artist: "nobu3withfoxy",
      licenseName: "CC BY 2.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:KTO2110-002_(51778435080).jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    }),
  },
  {
    gemId: "dff8c6dd-22d3-41b1-899c-35482ae9f774",
    placeName: "Kurama-dera Temple",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Kurama-Dera_%28Kyoto_Sakyo-ku%29_Temple_hdsr_S5_9.jpg/960px-Kurama-Dera_%28Kyoto_Sakyo-ku%29_Temple_hdsr_S5_9.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Hyppolyte de Saint-Rambert",
      licenseName: "CC BY 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Kurama-Dera_(Kyoto_Sakyo-ku)_Temple_hdsr_S5_9.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    }),
  },
  {
    gemId: "8bd1e29c-7539-4b5c-89b7-46ea62acd067",
    placeName: "Kyoto Botanical Gardens",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c9/Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg/960px-Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Hyppolyte de Saint-Rambert",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Kyoto_Botanical_Garden_Hdsr_IMG_8128.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Nishiki Market",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg/960px-Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg",
    imageCredit: kyotoGemCredit({
      artist: "collinox",
      licenseName: "CC BY 2.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Tsukemono_shop_by_collinox_in_Nishiki_Ichiba,_Kyoto.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    }),
  },
  {
    gemId: "1a0fccef-f7c6-4c5f-9c18-4effc25fb761",
    placeName: "Nishiki Market alley stalls",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg/960px-Tsukemono_shop_by_collinox_in_Nishiki_Ichiba%2C_Kyoto.jpg",
    imageCredit: kyotoGemCredit({
      artist: "collinox",
      licenseName: "CC BY 2.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Tsukemono_shop_by_collinox_in_Nishiki_Ichiba,_Kyoto.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
    }),
  },
  {
    gemId: "13e7dd0e-198c-49f2-83a5-164dd57f16bc",
    placeName: "Otagi Nenbutsu-ji Temple",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Otagi_Nenbutsu-ji_Temple.jpg/960px-Otagi_Nenbutsu-ji_Temple.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Rturke",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Otagi_Nenbutsu-ji_Temple.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: "dae4189d-1a81-4cc2-8fb4-01c561e20948",
    placeName: "Otagi Nenbutsu-ji",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/Otagi_Nenbutsu-ji_Temple.jpg/960px-Otagi_Nenbutsu-ji_Temple.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Rturke",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Otagi_Nenbutsu-ji_Temple.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Pontocho Alley",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg/960px-Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg",
    imageCredit: kyotoGemCredit({
      artist: "NevinThompson",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: "ee7a738d-a6e1-4637-a164-8ffe9997b58d",
    placeName: "Pontocho evening walk",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e3/Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg/960px-Pontocho_entrance_on_a_rainy_evening%2C_Kyoto%2C_August_2019.jpg",
    imageCredit: kyotoGemCredit({
      artist: "NevinThompson",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Pontocho_entrance_on_a_rainy_evening,_Kyoto,_August_2019.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: "7859f685-dcf2-4873-b5ce-5670bb804108",
    placeName: "Sannenzaka & Ninenzaka",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/66/Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg/960px-Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Basile Morin",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Pedestrian_road_with_pavements_and_paper_umbrellas,_Higashiyama-ku,_Kyoto,_Japan,_early_morning.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Sannenzaka Shopping Street",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/66/Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg/960px-Pedestrian_road_with_pavements_and_paper_umbrellas%2C_Higashiyama-ku%2C_Kyoto%2C_Japan%2C_early_morning.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Basile Morin",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Pedestrian_road_with_pavements_and_paper_umbrellas,_Higashiyama-ku,_Kyoto,_Japan,_early_morning.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: "e26d6e5a-ea33-4171-b14d-7592dcd9f56d",
    placeName: "Tetsugaku-no-Michi (Philosopher's Path)",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg/960px-Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Gzzz",
      licenseName: "CC BY 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Tetsugaku-no-michi_-_Philosopher%27s_Walk_-_Kyoto.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    }),
  },
  {
    gemId: "64a234a9-5222-427b-8bd0-fd677fedca1f",
    placeName: "Tofuku-ji Temple",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a5/Tofukuji_Temple%2C_Sammon_%28main_gate%29%2C_May_2017.jpg/960px-Tofukuji_Temple%2C_Sammon_%28main_gate%29%2C_May_2017.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Celuici",
      licenseName: "CC BY-SA 3.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Tofukuji_Temple,_Sammon_(main_gate),_May_2017.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    }),
  },
  {
    gemId: "96f46949-3c3d-49cd-91c7-dd51b99f2cfb",
    placeName: "Tofuku-ji Temple during autumn",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e7/Tofuku-ji%2C_Kyoto_-_Tofukuji6598.jpg/960px-Tofuku-ji%2C_Kyoto_-_Tofukuji6598.jpg",
    imageCredit: kyotoGemCredit({
      artist: "lumoplank",
      licenseName: "CC0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Tofuku-ji,_Kyoto_-_Tofukuji6598.jpg",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Togetsukyo Bridge",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/Togetsu-ky%C5%8D_bridge_at_golden_hour%2C_Kyoto%2C_Japan.jpg/960px-Togetsu-ky%C5%8D_bridge_at_golden_hour%2C_Kyoto%2C_Japan.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Basile Morin",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Togetsu-ky%C5%8D_bridge_at_golden_hour,_Kyoto,_Japan.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
  {
    gemId: "6e777567-a864-4f3a-b5a7-ef9481612dc3",
    placeName: "Yasaka Koshindo Temple",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/Yasaka_Koshindo%2C_May_2017.jpg/960px-Yasaka_Koshindo%2C_May_2017.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Celuici",
      licenseName: "CC BY-SA 3.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Yasaka_Koshindo,_May_2017.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Kyoto Tower",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Kyoto_Tower_low_angle_photo_2022-12-25.jpg/960px-Kyoto_Tower_low_angle_photo_2022-12-25.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Wei-Te Wong",
      licenseName: "CC BY-SA 2.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:Kyoto_Tower_low_angle_photo_2022-12-25.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    }),
  },
  {
    gemId: null,
    placeName: "Nishijin Textile Museum",
    imageUrl: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/14/%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg/960px-%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg",
    imageCredit: kyotoGemCredit({
      artist: "Lundariokn45",
      licenseName: "CC BY-SA 4.0",
      sourcePageUrl: "https://commons.wikimedia.org/wiki/File:%E8%A5%BF%E9%99%A3%E7%B9%94%E4%BC%9A%E9%A4%A8_%E5%85%A5%E5%8F%A3.jpg",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    }),
  },
];

/**
 * Set `image_url` and `image_credit` on the row each entry names, and NOTHING else. Idempotent: the same
 * values are rewritten. A missing row is a no-op, never an error.
 */
export async function applyKyotoGemPhotos(rows: readonly KyotoGemPhotoRow[] = KYOTO_GEM_PHOTOS): Promise<number> {
  let updated = 0;
  for (const row of rows) {
    const where = row.gemId
      ? eq(travelPulseHiddenGems.id, row.gemId)
      : and(ilike(travelPulseHiddenGems.city, "kyoto"), eq(travelPulseHiddenGems.placeName, row.placeName));
    const res = await db
      .update(travelPulseHiddenGems)
      .set({ imageUrl: row.imageUrl, imageCredit: row.imageCredit })
      .where(where)
      .returning({ id: travelPulseHiddenGems.id });
    updated += res.length;
  }
  return updated;
}
