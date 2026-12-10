/**
 * Load Leon-approved landing-event photos (Dec 9, 2026) into the LOCAL city_events rows.
 *
 * Idempotent: it compares the six photo/credit columns and updates only a row that differs.
 * It refuses any DATABASE_URL whose host is not a loopback/local host, so it can never write a
 * deployed database.
 *
 * Run: npx tsx scripts/seed-landing-event-photos.ts
 */
import "dotenv/config";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../server/db";
import { cityEvents } from "../shared/schema";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

function assertLocalDatabase(): void {
  const raw = process.env.DATABASE_URL ?? "";
  let hostname = "";
  try {
    hostname = new URL(raw).hostname.toLowerCase();
  } catch {
    hostname = "";
  }
  if (!raw || !LOCAL_HOSTS.has(hostname) || process.env.NODE_ENV === "production") {
    console.error(`refused: DATABASE_URL host "${hostname || "unparseable"}" is not local`);
    process.exit(1);
  }
}

const PHOTOS = [
  {
    sourceId: "kodaiji-autumn-night-2026",
    imagePath:
      "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d0/Kodai-ji_%282644437437%29.jpg/960px-Kodai-ji_%282644437437%29.jpg",
    imageAuthor: "KimonBerlin",
    imageAuthorUrl: "https://www.flickr.com/people/81943113@N00",
    imageLicense: "CC BY-SA 2.0",
    imageSource: "Wikimedia Commons",
  },
  {
    sourceId: "toji-autumn-night-2026",
    imagePath:
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ad/T%C5%8D-ji%2C_Ky%C5%8Dto_%28Yozakura%29.jpg/960px-T%C5%8D-ji%2C_Ky%C5%8Dto_%28Yozakura%29.jpg",
    imageAuthor: "Jean-Michel Lapointe",
    imageAuthorUrl: "https://commons.wikimedia.org/wiki/User:Benjamenta",
    imageLicense: "CC BY 4.0",
    imageSource: "Wikimedia Commons",
  },
  {
    sourceId: "minamiza-kaomise-2026",
    imagePath:
      "https://upload.wikimedia.org/wikipedia/commons/thumb/4/46/Minami-za_Theatre%2C_Kyoto_%28Jan_2020%29.jpg/960px-Minami-za_Theatre%2C_Kyoto_%28Jan_2020%29.jpg",
    imageAuthor: "Chainwit.",
    imageAuthorUrl: "https://commons.wikimedia.org/wiki/User:Chainwit.",
    imageLicense: "CC BY-SA 4.0",
    imageSource: "Wikimedia Commons",
  },
  {
    sourceId: "chionin-new-years-eve-bell-2026",
    imagePath:
      "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4a/Chion-in%2C_Sanmon_%28Main_Gate%29_-1_%28March_2016%29_-_panoramio.jpg/960px-Chion-in%2C_Sanmon_%28Main_Gate%29_-1_%28March_2016%29_-_panoramio.jpg",
    imageAuthor: "ttshr1970",
    imageAuthorUrl:
      "https://web.archive.org/web/20161102153512/http://www.panoramio.com/user/7641638?with_photo_id=128895939",
    imageLicense: "CC BY 3.0",
    imageSource: "Wikimedia Commons",
  },
] as const;

async function main(): Promise<void> {
  assertLocalDatabase();

  const ids = PHOTOS.map((p) => p.sourceId);
  const rows = await db
    .select({
      sourceId: cityEvents.sourceId,
      imagePath: cityEvents.imagePath,
      imageAuthor: cityEvents.imageAuthor,
      imageAuthorUrl: cityEvents.imageAuthorUrl,
      imageLicense: cityEvents.imageLicense,
      imageSource: cityEvents.imageSource,
      imageDownloadLocation: cityEvents.imageDownloadLocation,
    })
    .from(cityEvents)
    .where(and(eq(cityEvents.source, "manual"), eq(cityEvents.city, "Kyoto"), inArray(cityEvents.sourceId, ids)));

  const byId = new Map(rows.map((row) => [row.sourceId, row]));
  let updated = 0;
  let unchanged = 0;
  const missing: string[] = [];

  for (const photo of PHOTOS) {
    const current = byId.get(photo.sourceId);
    if (!current) {
      missing.push(photo.sourceId);
      continue;
    }
    const differs =
      current.imagePath !== photo.imagePath ||
      current.imageAuthor !== photo.imageAuthor ||
      current.imageAuthorUrl !== photo.imageAuthorUrl ||
      current.imageLicense !== photo.imageLicense ||
      current.imageSource !== photo.imageSource ||
      current.imageDownloadLocation !== null;
    if (!differs) {
      unchanged += 1;
      continue;
    }
    const changed = await db
      .update(cityEvents)
      .set({
        imagePath: photo.imagePath,
        imageAuthor: photo.imageAuthor,
        imageAuthorUrl: photo.imageAuthorUrl,
        imageLicense: photo.imageLicense,
        imageSource: photo.imageSource,
        imageDownloadLocation: null,
      })
      .where(and(eq(cityEvents.source, "manual"), eq(cityEvents.city, "Kyoto"), eq(cityEvents.sourceId, photo.sourceId)))
      .returning({ id: cityEvents.id });
    if (changed.length === 1) updated += 1;
    else missing.push(photo.sourceId);
  }

  console.log(`[landing-event-photos] updated ${updated}, unchanged ${unchanged}, missing ${missing.length}`);
  for (const id of missing) console.log(`  missing ${id}`);
  process.exit(missing.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
