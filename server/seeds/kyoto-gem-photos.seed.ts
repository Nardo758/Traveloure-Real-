/**
 * Kyoto gem covers — the seed that applies `shared/kyoto-gem-covers.ts` to rows that already exist.
 *
 * The list is DATA in a leaf module so the pinning test can read it without a database; this file is the writer, and
 * migration 446 is the same rows as SQL. All three are pinned equal by `server/__tests__/kyoto-gem-commons-covers.test.ts`
 * (list ↔ 446) and `server/__tests__/kyoto-gem-covers.db.test.ts` (name-keyed uniqueness).
 */
import { and, eq, ilike } from "drizzle-orm";
import { db } from "../db";
import { travelPulseHiddenGems } from "@shared/schema";
import { KYOTO_GEM_COVERS, type KyotoGemCoverRow } from "@shared/kyoto-gem-covers";

export { KYOTO_GEM_COVERS as KYOTO_GEM_PHOTOS };
export type { KyotoGemCoverRow as KyotoGemPhotoRow };

/**
 * Set `image_url` and `image_credit` on the row each entry names, and NOTHING else. Idempotent: the same values are
 * rewritten. A missing row is a no-op, never an error.
 */
export async function applyKyotoGemPhotos(rows: readonly KyotoGemCoverRow[] = KYOTO_GEM_COVERS): Promise<number> {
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
