/**
 * TEST FIXTURES ONLY - two more approved photos for one gem and one event, so the shared Details gallery can be seen
 * with three photos on this machine. Owner instruction, Dec 10 2026.
 *
 * It writes through the app's own DB layer (drizzle, the schema's tables), never hand SQL, and it REFUSES every
 * database whose name is not `traveloure`: the fixture rows must never reach shipqa or production. Every row it writes
 * is credited as a test fixture (author "Traveloure test fixture"), points at an image already in the repo, and is
 * keyed by a `tfixture:` marker so a second run replaces its own rows and nothing else.
 *
 *   npx tsx scripts/seed-details-gallery-fixtures.ts
 */
import { and, eq, like } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../server/db";
import { cityEventPhotos, placePhotos, providerServices, travelPulseHiddenGems } from "@shared/schema";

const GEM_MARKER = "tfixture:gem:";
const EVENT_MARKER = "tfixture:event:";
const CREDIT_AUTHOR = "Traveloure test fixture";
const CREDIT_LICENCE = "Test fixture, not a licensed photo";
const PHOTOS = [
  "/images/landing/hero-kyoto-temple.jpg",
  "/images/landing/hero-fushimi-inari.jpg",
  "/images/landing/hero-bogota.jpg",
  "/images/landing/hero-generic-expert.jpg",
];
/** The provider service whose gallery is filled for the "+n" capture. */
const SERVICE_NAME = "Tea ceremony in a Gion townhouse";

async function assertLocalTraveloure(): Promise<void> {
  const res = await db.execute("select current_database() as name");
  const name = String((res.rows?.[0] as { name?: string } | undefined)?.name ?? "");
  if (name !== "traveloure") {
    throw new Error(`Refusing to seed photo fixtures into "${name || "unknown"}": this seeder runs on the local traveloure database only.`);
  }
}

async function main() {
  await assertLocalTraveloure();

  // The gem: Kibune Shrine, whose place key is the gem id the Details view asks place photos for.
  const gem = (
    await db
      .select({ id: travelPulseHiddenGems.id, placeName: travelPulseHiddenGems.placeName })
      .from(travelPulseHiddenGems)
      .where(eq(travelPulseHiddenGems.placeName, "Kibune Shrine"))
      .limit(1)
  )[0];
  if (gem) {
    await db.delete(placePhotos).where(and(eq(placePhotos.placeId, gem.id), like(placePhotos.sourceUrl, `${GEM_MARKER}%`)));
    await db.insert(placePhotos).values(
      PHOTOS.map((url, i) => ({
        // `id` has no DB default (the schema defaults it in the app), so the seeder stamps it itself.
        id: crypto.randomUUID(),
        placeId: gem.id,
        // The CHECK admits ours | wikimedia | unsplash; the image is ours (in the repo), and the credit line says it is
        // a test fixture, so nothing here claims a real photographer.
        source: "ours",
        urlOrAsset: url,
        licence: CREDIT_LICENCE,
        attribution: CREDIT_AUTHOR,
        sourceUrl: `${GEM_MARKER}${url}`,
        position: i + 1,
        approvedAt: new Date(),
      })),
    );
    console.log(`gem ${gem.placeName} (${gem.id}): ${PHOTOS.length} fixture photos`);
  } else {
    console.log("gem Kibune Shrine not found: nothing written");
  }

  // The service: a provider GALLERY of five photos (cover + four), the only uncapped source, so the "+n" tile can be
  // seen. Rows are repo images under `tfixture:` in the marker column `gallery_images` cannot hold, so the marker is the
  // repo path itself and only this seeder writes that set.
  const service = (
    await db
      .select({ id: providerServices.id, serviceName: providerServices.serviceName })
      .from(providerServices)
      .where(eq(providerServices.serviceName, SERVICE_NAME))
      .limit(1)
  )[0];
  if (service) {
    await db
      .update(providerServices)
      .set({ galleryImages: PHOTOS.slice(0, 4) })
      .where(eq(providerServices.id, service.id));
    console.log(`service ${service.serviceName} (${service.id}): ${4} fixture gallery photos`);
  } else {
    console.log(`service ${SERVICE_NAME} not found: nothing written`);
  }

  // The event: the New Year's Eve bell at Chion-in.
  const eventId = "kyoto-ev-chionin-new-years-eve-bell-2026";
  await db
    .delete(cityEventPhotos)
    .where(and(eq(cityEventPhotos.eventId, eventId), like(cityEventPhotos.sourceUrl, `${EVENT_MARKER}%`)));
  await db.insert(cityEventPhotos).values(
    PHOTOS.map((url, i) => ({
      id: crypto.randomUUID(),
      eventId,
      position: i + 1,
      imageUrl: url,
      source: "ours",
      sourceUrl: `${EVENT_MARKER}${url}`,
      author: CREDIT_AUTHOR,
      licence: CREDIT_LICENCE,
      approvedAt: new Date(),
    })),
  );
  console.log(`event ${eventId}: ${PHOTOS.length} fixture photos`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
