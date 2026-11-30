/**
 * transport-map — a generated census of where transport/pickup data exists, is authored and is shown.
 *
 *   npx tsx scripts/audit/transport-map.ts
 *   npx tsx scripts/audit/transport-map.ts --check
 *
 * Writes docs/audit/transport-map.generated.md. It is a census, never hand-edited.
 * Platform-proof: readdir is sorted, the comparator is plain (no localeCompare), output uses LF,
 * and every path is forward-slashed.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = "docs/audit/transport-map.generated.md";
const FIELDS = "transportProvision, pickupAvailable, pickupAddress, meetingPoint, dropOffPoint, pickupCoverageMode, pickupPoint/pickupTime";

function walk(rel: string, out: string[] = []): string[] {
  const abs = path.join(ROOT, rel);
  for (const ent of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const child = `${rel}/${ent.name}`;
    if (ent.isDirectory()) walk(child, out);
    else if (/\.(ts|tsx|sql|json)$/.test(ent.name)) out.push(child.split(path.sep).join("/"));
  }
  return out;
}
const FILES = ["client/src", "shared", "server", "scripts", "playwright", "e2e"].flatMap((d) => walk(d));

function lineOf(file: string, needle: string): string {
  if (!FILES.includes(file)) throw new Error(`transport-map: ${file} is outside the sorted scan`);
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  const idx = text.split(/\r?\n/).findIndex((l) => l.includes(needle));
  if (idx < 0) throw new Error(`transport-map: ${needle} not found in ${file}`);
  return `${file}:${idx + 1}`;
}

type Source = { source: string; fields: string; envelope: "yes" | "no" | "not_applicable" | "null"; file: string; needle: string };
const SOURCES: Source[] = [
  { source: "provider_services (host listing)", fields: FIELDS, envelope: "yes", file: "shared/schema.ts", needle: 'meetingPoint: text("meeting_point")' },
  { source: "itinerary_items (plan rows)", fields: "transportProvided, pickupPoint, dropOffPoint", envelope: "yes", file: "shared/schema.ts", needle: 'itineraryItems = pgTable("itinerary_items"' },
  { source: "transport_legs (expert-arranged legs)", fields: "pickupPoint, pickupTime", envelope: "null", file: "shared/schema.ts", needle: 'pickupTime: text("pickup_time")' },
  { source: "service_route_points (pickup route stops)", fields: "ordered pickup stops (no labeled pickup fields)", envelope: "null", file: "shared/schema.ts", needle: 'serviceRoutePoints = pgTable("service_route_points"' },
  { source: "transport_booking_options (bookable rail)", fields: "none", envelope: "null", file: "shared/schema.ts", needle: 'transportBookingOptions = pgTable("transport_booking_options"' },
  { source: "service_transport_facts (ride catalog facts)", fields: "none", envelope: "null", file: "shared/schema.ts", needle: 'serviceTransportFacts = pgTable("service_transport_facts"' },
  { source: "Viator v1 feed", fields: "travelerPickup (start/end, pickup option, locations)", envelope: "no", file: "server/services/viator.service.ts", needle: "travelerPickup?: {" },
  { source: "Viator v2 product details", fields: "logistics.travelerPickup -> envelope (provided; pickupPoint null: LOC refs not resolved)", envelope: "yes", file: "server/services/viator.service.ts", needle: "withViatorTransport" },
  { source: "GetYourGuide partner feed", fields: "none", envelope: "not_applicable", file: "server/services/travelpayouts/getyourguide.service.ts", needle: "searchGetYourGuide" },
  { source: "Booking.com partner feed", fields: "none", envelope: "not_applicable", file: "server/services/booking-com.service.ts", needle: "BookingComHotel" },
  { source: "Fever / partner event feeds", fields: "none", envelope: "not_applicable", file: "server/services/fever.service.ts", needle: "FeverEvent" },
  { source: "DMO research content", fields: "none", envelope: "not_applicable", file: "server/services/dmo-ingestion.service.ts", needle: "KyotoIngestStats" },
  { source: "generic / custom / seed items", fields: "none", envelope: "not_applicable", file: "shared/content-logistics.ts", needle: "envelopeFromGenericContent" },
  { source: "city_events", fields: "none", envelope: "null", file: "shared/schema.ts", needle: 'cityEvents = pgTable("city_events"' },
];

type Surface = { surface: string; fields: string; file: string; needle: string };
const SURFACES: Surface[] = [
  { surface: "service-detail.tsx (public listing)", fields: "transportProvision", file: "client/src/pages/service-detail.tsx", needle: "transportProvisionText" },
  { surface: "city-feed-card.tsx (service tile)", fields: "meetingPoint, pickupAvailable", file: "client/src/components/city-feed-card.tsx", needle: "data.meetingPoint" },
  { surface: "plan/LegRow.tsx (plan leg row)", fields: "pickupPoint, pickupTime", file: "client/src/components/plan/LegRow.tsx", needle: "pickupPoint?: string" },
  { surface: "itinerary/TransportLeg.tsx", fields: "transport mode, duration, cost", file: "client/src/components/itinerary/TransportLeg.tsx", needle: "export interface TransportLegData" },
  { surface: "plancard/TransportSection.tsx", fields: "transport mode, duration, cost, alternatives", file: "client/src/components/plancard/TransportSection.tsx", needle: "function TransportModeSelector" },
  { surface: "plancard/UpNextHero.tsx", fields: "pickupPoint, pickupTime", file: "client/src/components/plancard/UpNextHero.tsx", needle: "action.pickupPoint" },
  { surface: "plan/WorkstationDays.tsx", fields: "pickupPoint, pickupTime", file: "client/src/components/plan/WorkstationDays.tsx", needle: "pickupPoint?: string" },
  { surface: "plancard/PlanCard.tsx", fields: "pickupPoint, pickupTime", file: "client/src/components/plancard/PlanCard.tsx", needle: "pickupPoint: tr.pickupPoint" },
  { surface: "plancard/primary-action.ts", fields: "pickupPoint, pickupTime", file: "client/src/components/plancard/primary-action.ts", needle: "pickupPoint: string | null" },
  { surface: "plancard/TripCardDays.tsx", fields: "ride suggestion, transport mode/legs (no pickup fields)", file: "client/src/components/plancard/TripCardDays.tsx", needle: "rideSuggestionFor" },
  { surface: "expert/service-picker-modal.tsx", fields: "provided, pickupPoint, dropOffPoint (envelope carried to item)", file: "client/src/components/expert/service-picker-modal.tsx", needle: "const logistics = envelopeToItineraryItemFields" },
  { surface: "details/DetailsView.tsx (bookable detail — NO transport fact)", fields: "none", file: "client/src/components/details/DetailsView.tsx", needle: "export function DetailsView" },
  { surface: "details/GemDetails.tsx (bookable detail — NO transport fact)", fields: "none", file: "client/src/components/details/GemDetails.tsx", needle: "export function GemDetails" },
  { surface: "details/SharedGemDetails.tsx (bookable detail — NO transport fact)", fields: "none", file: "client/src/components/details/SharedGemDetails.tsx", needle: "export function SharedGemDetails" },
  { surface: "city-feed-card-recommendation.tsx (bookable tile — NO transport fact)", fields: "none", file: "client/src/components/city-feed-card-recommendation.tsx", needle: "export function" },
  { surface: "pages/deals.tsx (deal card — NO transport fact)", fields: "none", file: "client/src/pages/deals.tsx", needle: "export function DealCard" },
  { surface: "travelpulse/CityCard.tsx (city tile — NO transport fact)", fields: "none", file: "client/src/components/travelpulse/CityCard.tsx", needle: "export function CityCard" },
  { surface: "landing/events-strip.tsx (event card — NO transport fact)", fields: "none", file: "client/src/components/landing/events-strip.tsx", needle: "function EventCard" },
  { surface: "pages/ready-made-detail.tsx (bookable detail — NO transport fact)", fields: "none", file: "client/src/pages/ready-made-detail.tsx", needle: "export default function ReadyMadeDetailPage" },
  { surface: "plan/PlanEntry.tsx (bookable event picker — NO transport fact)", fields: "none", file: "client/src/components/plan/PlanEntry.tsx", needle: "export function PlanEntryPanel" },
];

type Authoring = { form: string; fields: string; required: string; file: string; needle: string };
const AUTHORING: Authoring[] = [
  { form: "ServiceForm — Getting there", fields: "transportProvision, pickupAvailable, pickupAddress, meetingPoint, dropOffPoint, pickupCoverageMode", required: "no (empty stays NULL)", file: "client/src/components/ServiceForm.tsx", needle: "How do travelers get to the start?" },
  { form: "service-map-authoring — Pickup coverage", fields: "pickupCoverageMode, serviceRadius, pickup route stops", required: "no", file: "client/src/components/provider/service-map-authoring.tsx", needle: "pickupCoverageMode?: string" },
  { form: "plan/LegRow — pickup details", fields: "pickupPoint, pickupTime", required: "no", file: "client/src/components/plan/LegRow.tsx", needle: "const [pickupPoint" },
  { form: "PATCH /api/transport-legs — expert/admin API", fields: "pickupPoint, pickupTime", required: "no", file: "server/routes/transport-legs.routes.ts", needle: "pickupPoint: z.string().max(500)" },
  { form: "admin content facts — meeting point", fields: "meetingPoint", required: "no", file: "server/routes/content.routes.ts", needle: "meetingPoint: z.string().max(500).optional()" },
  { form: "service-languages-card — translation editor", fields: "meetingPoint", required: "no", file: "client/src/components/service-languages-card.tsx", needle: '{ key: "meetingPoint"' },
  { form: "seed — earn-demo", fields: "meetingPoint", required: "fixture only", file: "server/seeds/earn-demo.seed.ts", needle: "meetingPoint: method" },
  { form: "import/fixture — archetype seed", fields: "meetingPoint", required: "fixture only", file: "scripts/seed-archetype-fixtures.ts", needle: "fx.row.meetingPoint" },
  { form: "backfill — provider text sanitize", fields: "meetingPoint, pickupAddress, dropOffPoint", required: "no (backfill only)", file: "scripts/backfill-provider-text-sanitize.ts", needle: "meetingPoint: providerServices.meetingPoint" },
];

function esc(v: string): string { return v.replace(/\|/g, "\\|"); }
const rows = (cells: string[][]) => cells.map((c) => `| ${c.map(esc).join(" | ")} |`).join("\n");
const sources = SOURCES.map((r) => [r.source, r.fields, r.envelope, lineOf(r.file, r.needle)]);
const surfaces = SURFACES.map((r) => [r.surface, r.fields, lineOf(r.file, r.needle)]);
const authoring = AUTHORING.map((r) => [r.form, r.fields, r.required, lineOf(r.file, r.needle)]);

const doc = `# Transport map

Generated by \`scripts/audit/transport-map.ts\` from a sorted \`readdir\` scan of \`client/src\`, \`shared\`, \`server\`, \`scripts\`, \`playwright\` and \`e2e\`. Paths are forward-slashed and the file is LF. Do not edit by hand; run the generator.

## Viator pickup

**Viator v2 product details carry logistics.travelerPickup; product search does not.** server/services/viator.service.ts maps the details response through the shared viatorPickupEnvelope: any location or custom pickup is provided: "yes", an explicit empty/denied block is "no", and an absent block is all-null. The real 407697P2 response lists only LOC- references; no locations endpoint is called today, so pickupPoint stays null and no reference is resolved. The existing GET /api/viator/activities/:productCode returns product details as-is, so its response now includes transport; no client calls it, so cards do not change. Live search and import pickup stay null.

## Table 1 — content sources

| source | transport fields carried | envelope value | file:line where set |
|---|---|---|---|
${rows(sources)}

## Table 2 — surfaces

A surface with \`none\` shows a bookable item but draws no transport fact.

| route / component | fields read | file:line |
|---|---|---|
${rows(surfaces)}

## Table 3 — authoring

| form | fields written | required? | file:line |
|---|---|---|---|
${rows(authoring)}
`;

const check = process.argv.includes("--check");
const target = path.join(ROOT, OUT);
if (check) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n") : "";
  if (current !== doc) {
    console.error(`${OUT} is stale. Run: npx tsx scripts/audit/transport-map.ts`);
    process.exit(1);
  }
  console.log(`transport map current (${SOURCES.length} sources, ${SURFACES.length} surfaces, ${AUTHORING.length} authoring places).`);
} else {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, doc, "utf8");
  console.log(`wrote ${OUT} — ${SOURCES.length} sources, ${SURFACES.length} surfaces, ${AUTHORING.length} authoring places`);
}
