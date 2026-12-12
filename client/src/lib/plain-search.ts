/**
 * Plain-language search on the client: the approved strings (board-plain-language-search, S1 to S40), the
 * fixed starter ideas per city, and the one adapter from the city feed payload to the shared engine's items.
 *
 * The engine itself is `@shared/plain-language-search` (pure). Nothing here calls the network.
 */
import {
  PART_OF_DAY_WINDOW,
  isSourcedFree,
  plainAreaKey,
  whenLabel,
  type PlainArea,
  type PlainFilters,
  type PlainItem,
  type Relaxation,
} from "@shared/plain-language-search";
import { gemCategory } from "@/lib/feed-stream";

const DOT = String.fromCharCode(0xb7);

export const PLS_COPY = {
  /** S1 */ placeholder: (city: string) => `Search ${city} in plain words`,
  /** S2 */ tryLabel: "Try",
  /** S7 */ pickerPlaceholder: "What do you want to add?",
  /** S11 */ searchFor: (typed: string) => `Search for "${typed}"`,
  /** S12 */ readAs: "We read this as",
  /** S14 */ free: "Free",
  /** S17 */ results: (n: number) => (n === 1 ? "1 result" : `${n} results`),
  /** S18 */ clear: "Clear search",
  /** S21 */ matches: (parts: readonly string[]) => `Matches: ${parts.join(", ")}`,
  /** S22 */ onMap: (n: number, m: number) => `${n} of ${m} on the map`,
  /** S24 */ addTo: (day: string) => `Add to ${day}`,
  /** S26 */ dropOne: "Drop one of these to see more:",
  /** S27 */ allOf: (city: string) => `All of ${city}`,
  /** S28 */ includePaid: "Include paid options",
  /** S29 */ anyTimeOn: (day: string) => `Any time on ${day}`,
  /** S30 */ narrowedMost: (filter: string) => `${filter} narrowed this the most.`,
  /** S31 */ showingAll: (city: string) => `Showing all of ${city}.`,
  /** S32 */ backTo: (area: string) => `Back to ${area}`,
  /** S33 */ nothingMatches: (typed: string) => `Nothing matches "${typed}".`,
  /** S34 */ tryFewer: "Try fewer words, or tap one of the ideas above.",
  /** S35 */ wordsOnly: 'We searched for the words you typed. Add a day, an area or "free" to narrow it.',
  /** S38 */ anyDay: (part: string) => `Any day ${part}`,
  /** S39 */ anyKind: "Any kind of place",
  /** S40 */ remove: (filter: string) => `Remove ${filter}`,
} as const;

/** Strings the board did not carry. Logged in WORDING-PROPOSALS as UNAPPROVED. */
export const PLS_DRAFT_COPY = {
  tonight: "Tonight",
  weekend: "This weekend",
  anyDayOrTime: "Any day or time",
  withoutWord: (word: string) => `Without "${word}"`,
  areaPins: "A numbered pin is an area, not an exact address.",
  add: "Add",
  searchButton: "Search",
  fromGuide: (city: string) => `From our ${city} guide`,
  countTail: (n: number) => (n === 1 ? "1 result" : `${n} results`),
} as const;

/** S3 to S6: fixed per city by us (Q5). `{area}` is the city's own first listed area. */
export const PLS_FEED_STARTERS: Readonly<Record<string, readonly string[]>> = {
  kyoto: ["Something fun Saturday night", "Free this weekend", "Dinner with kids", "Quiet dinner near Gion"],
};
export const PLS_FEED_STARTERS_DEFAULT: readonly string[] = ["Something fun Saturday night", "Free this weekend", "Dinner with kids"];
/** S8 to S10 */
export const PLS_PICKER_STARTERS: readonly string[] = ["Dinner near here", "Something free", "Open this evening"];

export function feedStarters(citySlug: string | null | undefined): readonly string[] {
  return PLS_FEED_STARTERS[String(citySlug ?? "").toLowerCase()] ?? PLS_FEED_STARTERS_DEFAULT;
}

/* ---- areas ------------------------------------------------------------------------------------------ */

export interface PlainAreaPoint extends PlainArea {
  lat: number | null;
  lng: number | null;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** The city's own areas, each findable by its name and by each half of a "A / B" or "A & B" name. */
export function plainAreas(neighborhoods: readonly any[] | null | undefined): PlainAreaPoint[] {
  return (neighborhoods ?? [])
    .map((hood): PlainAreaPoint | null => {
      const label = String(hood?.name ?? "").trim();
      const key = plainAreaKey(hood?.slug ?? label);
      if (!label || !key) return null;
      const halves = label.split(/\s*[/&]\s*/).map((s) => s.trim()).filter((s) => s && s !== label);
      return { key, label, aliases: halves, lat: num(hood?.centroidLat), lng: num(hood?.centroidLng) };
    })
    .filter((a): a is PlainAreaPoint => a !== null);
}

function areaFor(areas: readonly PlainAreaPoint[], value: unknown): PlainAreaPoint | null {
  const key = plainAreaKey(value);
  if (!key) return null;
  return areas.find((a) => a.key === key) ?? areas.find((a) => plainAreaKey(a.label) === key) ?? null;
}

/* ---- items ------------------------------------------------------------------------------------------ */

export interface PlainFeedItem extends PlainItem {
  /** One line under the title: kind, area, and the day or hours we hold. */
  meta: string;
  /** The stored fact line, said as stored. */
  fact: string | null;
  /** What the feed's own Add dialog takes. */
  addPayload: Record<string, unknown>;
  itemType: string;
  locationName: string | null;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayText(iso: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  return m ? `${Number(m[3])} ${MONTH_SHORT[Number(m[2]) - 1]}` : null;
}

function clockText(time: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(time ?? ""));
  if (!m) return null;
  const h = Number(m[1]);
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m[2] === "00" ? `${h12} ${suffix}` : `${h12}:${m[2]} ${suffix}`;
}

function eventWhen(first: string | null, last: string | null, time: string | null): string | null {
  const a = dayText(first);
  if (!a) return null;
  const b = last && last !== first ? dayText(last) : null;
  const days = b ? `${a} to ${b}` : a;
  const at = clockText(time);
  return at ? `${days}, ${at}` : days;
}

function gemItem(gem: any, city: string, areas: readonly PlainAreaPoint[]): PlainFeedItem | null {
  const title = String(gem?.placeName ?? "").trim();
  if (!gem?.id || !title) return null;
  const area = areaFor(areas, gem.neighborhood);
  const category = gemCategory(gem.placeType);
  const hours = typeof gem.hours === "string" && gem.hours.trim() ? gem.hours.trim() : null;
  const admission = typeof gem.admission === "string" && gem.admission.trim() ? gem.admission.trim() : null;
  const kindWord = typeof gem.placeType === "string" && gem.placeType ? gem.placeType[0].toUpperCase() + gem.placeType.slice(1) : null;
  const bestFor = Array.isArray(gem.bestFor) ? gem.bestFor.filter((t: unknown) => typeof t === "string") : [];
  return {
    id: `gem-${gem.id}`,
    kind: "place",
    title,
    text: [gem.description, gem.whyLocalsLoveIt, gem.placeType].filter((t) => typeof t === "string").join(" "),
    tags: bestFor,
    areaKey: area?.key ?? null,
    areaLabel: area?.label ?? null,
    category,
    hoursText: hours,
    admissionText: admission,
    factSourced: typeof gem.sourceUrl === "string" && gem.sourceUrl.trim().length > 0,
    lat: area?.lat ?? null,
    lng: area?.lng ?? null,
    meta: [kindWord, area?.label].filter(Boolean).join(` ${DOT} `),
    fact: [hours, admission].filter(Boolean).join(` ${DOT} `) || null,
    addPayload: { title, description: gem.description, city, type: "gem", sourceContentId: gem.id },
    itemType: category === "eat" ? "dining" : category === "stay" ? "hotel" : "activity",
    locationName: area?.label ?? city,
  };
}

function eventItem(event: any, city: string, areas: readonly PlainAreaPoint[]): PlainFeedItem | null {
  const title = String(event?.title ?? event?.name ?? "").trim();
  const id = String(event?.id ?? event?.eventId ?? "");
  if (!id || !title) return null;
  const own = event.provider === "city_events" || event.planKind === "city_event";
  const first = typeof event.date === "string" ? event.date.slice(0, 10) : typeof event.firstDate === "string" ? event.firstDate.slice(0, 10) : null;
  const last = typeof event.endDate === "string" ? event.endDate.slice(0, 10) : typeof event.lastDate === "string" ? event.lastDate.slice(0, 10) : null;
  const time = typeof event.startTime === "string" && /^\d{1,2}:\d{2}/.test(event.startTime) ? event.startTime.slice(0, 5) : null;
  const area = areaFor(areas, event.areaName ?? event.neighbourhood);
  const venue = typeof event.venueName === "string" && event.venueName.trim() ? event.venueName.trim() : null;
  const lat = event.located === false ? null : num(event.latitude);
  const lng = event.located === false ? null : num(event.longitude);
  return {
    id: `event-${id}`,
    // A partner's event is never "free" here, whatever price it carries.
    kind: own ? "event" : "partner_event",
    title,
    text: [event.hook, event.description, event.category, event.subcategory, venue].filter((t) => typeof t === "string").join(" "),
    areaKey: area?.key ?? null,
    areaLabel: area?.label ?? null,
    category: "events",
    firstDate: first,
    lastDate: last,
    startTime: time,
    lat: lat !== null && lng !== null ? lat : area?.lat ?? null,
    lng: lat !== null && lng !== null ? lng : area?.lng ?? null,
    meta: [venue ?? area?.label, eventWhen(first, last, time)].filter(Boolean).join(` ${DOT} `),
    fact: null,
    addPayload: own
      ? { title, city, type: "city_event", sourceContentId: String(event.sourceId ?? id) }
      : { title, city, type: "event", sourceContentId: id },
    itemType: "activity",
    locationName: venue ?? area?.label ?? city,
  };
}

function listingItem(service: any, city: string, areas: readonly PlainAreaPoint[]): PlainFeedItem | null {
  const title = String(service?.serviceName ?? "").trim();
  if (!service?.id || !title) return null;
  const area = areaFor(areas, service.neighborhood);
  return {
    id: `listing-${service.id}`,
    // A provider's listing is never "free" here, whatever price it carries.
    kind: "listing",
    title,
    text: [service.shortDescription, service.description, service.categoryName, service.serviceType].filter((t) => typeof t === "string").join(" "),
    tags: Array.isArray(service.contentAffinityTags) ? service.contentAffinityTags.filter((t: unknown) => typeof t === "string") : [],
    areaKey: area?.key ?? null,
    areaLabel: area?.label ?? null,
    category: "services",
    lat: area?.lat ?? null,
    lng: area?.lng ?? null,
    meta: [service.categoryName, area?.label].filter((t) => typeof t === "string" && t).join(` ${DOT} `),
    fact: null,
    addPayload: { title, description: service.shortDescription, city, type: "service", sourceContentId: String(service.id) },
    itemType: "activity",
    locationName: area?.label ?? city,
  };
}

export interface PlainFeedSource {
  neighborhoods?: readonly any[] | null;
  gems?: readonly any[] | null;
  events?: readonly any[] | null;
  services?: readonly any[] | null;
}

/** Everything the city feed holds that a plain-language search can find, once each. */
export function buildPlainItems(source: PlainFeedSource, city: string): { items: PlainFeedItem[]; areas: PlainAreaPoint[] } {
  const areas = plainAreas(source.neighborhoods);
  const seen = new Set<string>();
  const items: PlainFeedItem[] = [];
  const push = (item: PlainFeedItem | null) => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };
  for (const event of source.events ?? []) push(eventItem(event, city, areas));
  for (const hood of source.neighborhoods ?? []) for (const gem of (hood?.gems ?? []) as any[]) push(gemItem(gem, city, areas));
  for (const gem of source.gems ?? []) push(gemItem(gem, city, areas));
  for (const service of source.services ?? []) push(listingItem(service, city, areas));
  return { items, areas };
}

/* ---- pins ------------------------------------------------------------------------------------------- */

export interface PlainPin {
  key: string;
  lat: number;
  lng: number;
  /** An event's own venue point, or an area's center standing for the places in it. */
  kind: "event" | "area";
  label: string;
  count: number;
}

/** Pins for the results as filtered: an event at its own venue, everything else counted at its area's center. */
export function plainPins(results: readonly PlainFeedItem[]): { pins: PlainPin[]; located: number } {
  const pins: PlainPin[] = [];
  const byArea = new Map<string, PlainPin>();
  let located = 0;
  for (const item of results) {
    if (item.lat == null || item.lng == null) continue;
    located += 1;
    if (item.kind === "event" || item.kind === "partner_event") {
      pins.push({ key: item.id, lat: item.lat, lng: item.lng, kind: "event", label: item.title, count: 1 });
      continue;
    }
    const key = item.areaKey ?? `${item.lat},${item.lng}`;
    const pin = byArea.get(key);
    if (pin) pin.count += 1;
    else byArea.set(key, { key: `area-${key}`, lat: item.lat, lng: item.lng, kind: "area", label: item.areaLabel ?? "", count: 1 });
  }
  return { pins: [...pins, ...Array.from(byArea.values())], located };
}

/* ---- labels ----------------------------------------------------------------------------------------- */

/** What one zero-match option is called on its button. */
export function relaxationLabel(option: Relaxation, filters: PlainFilters, city: string): string {
  if (option.kind === "area") return PLS_COPY.allOf(city);
  if (option.kind === "free") return PLS_COPY.includePaid;
  if (option.kind === "part") return PLS_COPY.anyTimeOn(whenLabel({ when: filters.when, part: null }) ?? "");
  if (option.kind === "day") return PLS_COPY.anyDay(filters.part ?? "");
  if (option.kind === "category") return PLS_COPY.anyKind;
  if (option.kind === "word") return PLS_DRAFT_COPY.withoutWord(option.word ?? option.dropped);
  return PLS_DRAFT_COPY.anyDayOrTime;
}

/** Is the search showing its own result list (anything beyond a category pill)? */
export function plainSearchShown(filters: PlainFilters): boolean {
  return !!(filters.when || filters.part || filters.free || filters.area || filters.words.length > 0);
}

/** Only the traveler's own words, no filter we understood. */
export function plainWordsOnly(filters: PlainFilters): boolean {
  return filters.words.length > 0 && !filters.when && !filters.part && !filters.free && !filters.area && !filters.category;
}

export { PART_OF_DAY_WINDOW, isSourcedFree };
