/**
 * Venue "what's on" pages, part 1 (migration 487): the shared rules, and source pins on the migration, the routes
 * and the wiring. No database and no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  VENUE_AUTO_LINK_RADIUS_M, VENUES_ROW_MAX, autoLinkVenue, eventVenueLink, isReservedVenueSlug, isVagueVenueName, metersBetween,
  slugChangeRefused, uniqueVenueSlug, venueCanSave, venueCity, venueCreateBodySchema, venueEventBadges, venueIndexable,
  venueLinkBodySchema, venueNameKey, venueOutsideCity, venuePath, venueSlug, venueUpdateBodySchema, weekendOf,
} from "../event-venues";

const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), "utf8");
const KYOTO = venueCity("Kyoto")!;
// One degree of latitude is 111.195 km on the sphere the distance helper uses.
const north = (meters: number) => ({ lat: KYOTO.lat + meters / 111_195, lng: KYOTO.lng });
const venue = (over: Record<string, unknown> = {}) => ({ id: "v1", cityKey: "kyoto", nameKey: "yasaka shrine", lat: KYOTO.lat, lng: KYOTO.lng, status: "live", ...over });
const event = (over: Record<string, unknown> = {}) => ({ city: "Kyoto", venue: "Yasaka Shrine", venueLat: KYOTO.lat, venueLng: KYOTO.lng, ...over });

test("S1 name key: case, accents, punctuation, spacing and a leading 'the' do not matter", () => {
  assert.equal(venueNameKey("The Minamiza  Theatre."), "minamiza theatre");
  assert.equal(venueNameKey("Café de l'Étoile"), "cafe de letoile");
  assert.equal(venueNameKey("Rock & Roll Hall"), "rock and roll hall");
  assert.equal(venueNameKey("The"), "the");
  assert.equal(venueNameKey("  "), "");
  assert.equal(venueNameKey(null), "");
});

test("S2 slug: lower case, hyphens, no accents, no stray hyphens", () => {
  assert.equal(venueSlug("Yasaka Shrine"), "yasaka-shrine");
  assert.equal(venueSlug("  ROHM Theatre Kyoto!  "), "rohm-theatre-kyoto");
  assert.equal(venueSlug("Teatro Colón (Bogotá)"), "teatro-colon-bogota");
  assert.equal(venueSlug("St. Paul's Cathedral"), "st-pauls-cathedral");
  assert.equal(venueSlug("八坂神社"), null);
  assert.equal(venueSlug("!!!"), null);
});

test("S3 a clash adds the neighborhood, then a number; a reserved slug is never handed out", () => {
  assert.equal(uniqueVenueSlug("Blue Note", []), "blue-note");
  assert.equal(uniqueVenueSlug("Blue Note", ["blue-note"], "Gion"), "blue-note-gion");
  assert.equal(uniqueVenueSlug("Blue Note", ["blue-note", "blue-note-gion"], "Gion"), "blue-note-2");
  assert.equal(uniqueVenueSlug("Blue Note", new Set(["blue-note", "blue-note-2"])), "blue-note-3");
  assert.equal(isReservedVenueSlug("upcoming"), true);
  assert.equal(uniqueVenueSlug("Upcoming", []), "upcoming-2");
  assert.equal(uniqueVenueSlug("八坂神社", []), null);
});

test("S4 Q8: a live venue's slug never changes; a hidden one may still be corrected", () => {
  assert.equal(slugChangeRefused({ slug: "yasaka-shrine", status: "live" }, "yasaka"), true);
  assert.equal(slugChangeRefused({ slug: "yasaka-shrine", status: "live" }, "yasaka-shrine"), false);
  assert.equal(slugChangeRefused({ slug: "yasaka-shrine", status: "live" }, undefined), false);
  assert.equal(slugChangeRefused({ slug: "yasaka-shrine", status: "hidden" }, "yasaka"), false);
});

test("V1 vague names are not venues", () => {
  for (const name of ["Old Town", "Multiple venues", "Various Locations", "Centro Histórico", "TBA", "Online", "The Old Town", "", "  "]) {
    assert.equal(isVagueVenueName(name), true, name);
  }
  assert.equal(isVagueVenueName("Kyoto", { city: "Kyoto" }), true);
  assert.equal(isVagueVenueName("Gion", { city: "Kyoto", neighbourhood: "Gion" }), true);
  assert.equal(isVagueVenueName("Yasaka Shrine", { city: "Kyoto", neighbourhood: "Gion" }), false);
  assert.equal(isVagueVenueName("Old Town Hall"), false);
});

test("M1 Q2: the 300 m boundary", () => {
  assert.equal(VENUE_AUTO_LINK_RADIUS_M, 300);
  const at = (m: number) => autoLinkVenue(event({ venueLat: north(m).lat }), [venue()]);
  assert.equal(at(0)?.id, "v1");
  assert.equal(at(299)?.id, "v1");
  assert.equal(at(301), null);
  assert.equal(at(2000), null);
  assert.ok(Math.abs(metersBetween(KYOTO, north(300)) - 300) < 0.5);
});

test("M2 Q2: city, cleaned name, live status and both points are all required", () => {
  assert.equal(autoLinkVenue(event({ venue: "the YASAKA shrine!" }), [venue()])?.id, "v1");
  assert.equal(autoLinkVenue(event({ venue: "Yasaka Jinja" }), [venue()]), null);
  assert.equal(autoLinkVenue(event(), [venue({ status: "hidden" })]), null);
  assert.equal(autoLinkVenue(event(), [venue({ cityKey: "osaka" })]), null);
  assert.equal(autoLinkVenue(event({ venueLat: null }), [venue()]), null);
  assert.equal(autoLinkVenue(event(), [venue({ lat: null, lng: null })]), null);
  assert.equal(autoLinkVenue(event({ city: "Atlantis" }), [venue()]), null);
  assert.equal(autoLinkVenue(event({ outsideCity: true }), [venue()]), null);
  assert.equal(autoLinkVenue(event({ venue: "Old Town" }), [venue({ nameKey: "old town" })]), null);
});

test("M3 two matching venues: the nearer one", () => {
  const far = venue({ id: "far", lat: north(250).lat });
  const near = venue({ id: "near", lat: north(40).lat });
  assert.equal(autoLinkVenue(event(), [far, near])?.id, "near");
});

test("C1 Q9: a point outside the city is refused, by the default distance or the admin's own", () => {
  assert.equal(venueOutsideCity(north(5_000), KYOTO), false);
  assert.equal(venueOutsideCity(north(80_000), KYOTO), true);
  assert.equal(venueOutsideCity(north(30_000), KYOTO, 25), true);
  assert.equal(venueOutsideCity(north(30_000), KYOTO, null), false);
  assert.equal(venueCity("kyoto")?.name, "Kyoto");
  assert.equal(venueCity("Atlantis"), null);
});

test("I1 Q6: indexable only with at least one upcoming event", () => {
  assert.equal(venueIndexable(0), false);
  assert.equal(venueIndexable(1), true);
  assert.equal(venueIndexable(7), true);
  assert.equal(venueIndexable(Number.NaN), false);
});

test("B1 badges: Tonight, This weekend and Free from the event's own dates and stored price", () => {
  // 2026-12-11 is a Friday.
  assert.deepEqual(weekendOf("2026-12-11"), { start: "2026-12-12", end: "2026-12-13" });
  assert.deepEqual(weekendOf("2026-12-13"), { start: "2026-12-13", end: "2026-12-13" });
  assert.deepEqual(venueEventBadges({ firstDate: "2026-12-11", lastDate: "2026-12-11", isFree: true }, "2026-12-11"), { tonight: true, thisWeekend: false, free: true });
  assert.deepEqual(venueEventBadges({ firstDate: "2026-12-13", lastDate: "2026-12-13" }, "2026-12-11"), { tonight: false, thisWeekend: true, free: false });
  assert.deepEqual(venueEventBadges({ firstDate: "2026-12-10", lastDate: "2026-12-14", isFree: null }, "2026-12-11"), { tonight: true, thisWeekend: true, free: false });
  assert.deepEqual(venueEventBadges({ firstDate: "2026-12-31", lastDate: "2026-12-31" }, "2026-12-11"), { tonight: false, thisWeekend: false, free: false });
});

test("P1 page address, Save rule (Q4), row size and the event's venue link", () => {
  assert.equal(venuePath("kyoto", "yasaka-shrine"), "/venues/kyoto/yasaka-shrine");
  assert.equal(venueCanSave({ placeId: "abc" }), true);
  assert.equal(venueCanSave({ placeId: " " }), false);
  assert.equal(venueCanSave({ placeId: null }), false);
  assert.equal(VENUES_ROW_MAX, 6);
  assert.deepEqual(eventVenueLink({ name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", status: "live" }), {
    name: "Yasaka Shrine", cityKey: "kyoto", slug: "yasaka-shrine", path: "/venues/kyoto/yasaka-shrine",
  });
  assert.equal(eventVenueLink({ name: "X", cityKey: "kyoto", slug: "x", status: "hidden" }), null);
  assert.equal(eventVenueLink(null), null);
});

test("A1 admin bodies are strict: unknown keys, a city on update and a bad slug are refused", () => {
  assert.equal(venueCreateBodySchema.safeParse({ city: "Kyoto", name: "Yasaka Shrine" }).success, true);
  assert.equal(venueCreateBodySchema.safeParse({ city: "Kyoto", name: "Yasaka Shrine", id: "x" }).success, false);
  assert.equal(venueCreateBodySchema.safeParse({ city: "Kyoto", name: "Yasaka Shrine", slug: "Not A Slug" }).success, false);
  assert.equal(venueCreateBodySchema.safeParse({ city: "Kyoto", name: "Yasaka Shrine", coordSource: "google" }).success, false);
  assert.equal(venueCreateBodySchema.safeParse({ city: "Kyoto", name: "Yasaka Shrine", officialUrl: "javascript:alert(1)" }).success, false);
  assert.equal(venueUpdateBodySchema.safeParse({ address: "625 Gionmachi" }).success, true);
  assert.equal(venueUpdateBodySchema.safeParse({ city: "Osaka" }).success, false);
  assert.equal(venueUpdateBodySchema.safeParse({ nameKey: "x" }).success, false);
  assert.equal(venueLinkBodySchema.safeParse({ venueId: "v1" }).success, true);
  assert.equal(venueLinkBodySchema.safeParse({ venueId: "v1", eventId: "e" }).success, false);
});

test("R1 migration 487: one empty table, one nullable column, no CHECK, no data, registered and declared", () => {
  const sql = read("server/migrations/487_venue_whats_on.sql");
  const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.match(code, /CREATE TABLE IF NOT EXISTS event_venues/);
  assert.match(code, /CREATE UNIQUE INDEX IF NOT EXISTS event_venues_city_slug_uniq ON event_venues \(city_key, slug\)/);
  assert.match(code, /ALTER TABLE city_events ADD COLUMN IF NOT EXISTS venue_id varchar\(64\);/);
  assert.doesNotMatch(code, /\bCHECK\b|\bINSERT\b|\bUPDATE\b|\bDROP\b/i);
  assert.match(read("server/migrations/migration-files.ts"), /"487_venue_whats_on\.sql"/);
  const schema = read("shared/schema.ts");
  assert.match(schema, /export const eventVenues = pgTable\("event_venues"/);
  assert.match(schema, /uniqueIndex\("event_venues_city_slug_uniq"\)/);
  assert.match(schema, /venueId: varchar\("venue_id", \{ length: 64 \}\)/);
});

test("R2 routes: two public reads, admin writes behind sign-in and the admin role, strict bodies, mounted", () => {
  const routes = read("server/routes/event-venues.routes.ts");
  assert.ok(routes.indexOf('"/api/venues/:city/upcoming"') < routes.indexOf('"/api/venues/:city/:slug"'));
  for (const line of ['router.post("/api/admin/venues", isAuthenticated', 'router.patch("/api/admin/venues/:id", isAuthenticated',
    'router.put("/api/admin/city-events/:id/venue", isAuthenticated', 'router.delete("/api/admin/city-events/:id/venue", isAuthenticated']) {
    assert.ok(routes.includes(line), line);
  }
  assert.equal((routes.match(/await requireVenueAdmin\(req, res\)/g) ?? []).length, 5);
  assert.doesNotMatch(routes, /req\.body\.(?!\w*\))/);
  assert.match(read("server/routes.ts"), /app\.use\(eventVenuesRoutes\)/);
  assert.match(read("server/__tests__/mutation-auth/admin-mutation-inventory.ts"), /event-venues\.routes\.ts/);
});

test("R3 service: live venues only, slug guard in the statement, auto-link fills an empty venue only, no backfill", () => {
  const svc = read("server/services/event-venues.service.ts");
  assert.match(svc, /eq\(eventVenues\.slug, slug\), eq\(eventVenues\.status, "live"\)/);
  assert.match(svc, /changesSlug \? and\(eq\(eventVenues\.id, id\), ne\(eventVenues\.status, "live"\)\)/);
  assert.match(svc, /\.where\(and\(eq\(cityEvents\.id, cityEventId\), isNull\(cityEvents\.venueId\)\)\)/);
  assert.match(svc, /notGoogleHoursRow\(\)/);
  assert.match(svc, /placePhotosFor\(placeId, 1\)/);
  // The only writers of event_venues are the two admin functions.
  assert.equal((svc.match(/\.insert\(eventVenues\)/g) ?? []).length, 1);
  assert.equal((svc.match(/\.update\(eventVenues\)/g) ?? []).length, 1);
});

test("R4 wiring: approval runs the auto-link, and the event reads carry the venue page", () => {
  assert.match(read("server/services/expert-local-events.service.ts"), /autoLinkEventVenue\(result\.cityEventId\)/);
  const events = read("server/services/city-events.service.ts");
  assert.match(events, /export async function venuePagesFor/);
  assert.equal((events.match(/await venuePagesFor\(/g) ?? []).length, 2);
  assert.match(read("server/services/event-page.service.ts"), /venuePagesFor\(\[row\]\)/);
});
