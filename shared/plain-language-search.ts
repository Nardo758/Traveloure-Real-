/**
 * Plain-language search (board-plain-language-search, approved Dec 11 2026; rulings Q1 to Q8).
 *
 * PURE and deterministic: no network, no database, no AI, no device clock and no device zone. A sentence
 * becomes ONE filter state; the same state is what the quick filters (Tonight, This weekend, Free, the
 * category pills) set, so a search chip and a quick filter can never disagree.
 *
 * Rules that must not be weakened:
 *   - Every day and hour is worked out in the CITY's zone. With no zone, day and hour words are not turned
 *     into filters at all (they stay as text), so a time chip is never drawn from the device's clock.
 *   - Tonight is max(now, 5 pm) to 4 am, and rolls to the next evening at 4 am. An event with a date and no
 *     published time is never "tonight"; it is "this weekend" when it falls on Friday to Sunday.
 *   - Free means an explicit, sourced free-admission fact on one of our own places. A partner's zero price
 *     and a provider's zero-priced listing are never free.
 *   - A place with no date is in a timed search only when its stored hours are known to cover the window.
 *   - kid-friendly, pet-friendly and quiet are text, not filters: nothing we store states them.
 */

export type PartOfDay = "morning" | "afternoon" | "evening" | "night";
export const PARTS_OF_DAY: readonly PartOfDay[] = ["morning", "afternoon", "evening", "night"];

/** Minutes from midnight. Night runs past midnight (8 pm to 2 am). */
export const PART_OF_DAY_WINDOW: Readonly<Record<PartOfDay, { start: number; end: number }>> = {
  morning: { start: 6 * 60, end: 12 * 60 },
  afternoon: { start: 12 * 60, end: 17 * 60 },
  evening: { start: 17 * 60, end: 22 * 60 },
  night: { start: 20 * 60, end: 26 * 60 },
};
export const TONIGHT_START_MIN = 17 * 60;
export const TONIGHT_END_MIN = 4 * 60;
/** An undated place is "open in the window" when its hours overlap it by this much (or by all of a shorter window). */
export const HOURS_COVER_MIN_OVERLAP = 60;

export type WhenFilter =
  | { kind: "tonight" }
  | { kind: "weekend" }
  /** `ref` is today, tomorrow, or a weekday (0 = Sunday): the next one, today included. */
  | { kind: "day"; ref: "today" | "tomorrow" | number }
  /** One fixed calendar day (a plan's own day), with the words it is called by. */
  | { kind: "date"; iso: string; label: string };

export interface AreaFilter {
  key: string;
  label: string;
}

export interface CategoryFilter {
  id: string;
  label: string;
  /** A narrower kind inside the category ("live music"): the item's own text must hold one of these. */
  needles: string[] | null;
}

export interface PlainFilters {
  when: WhenFilter | null;
  /** With no `when`, a part of day means that part of any day. */
  part: PartOfDay | null;
  free: boolean;
  area: AreaFilter | null;
  category: CategoryFilter | null;
  /** The traveler's own leftover words, searched as text. */
  words: string[];
}

export const EMPTY_PLAIN_FILTERS: PlainFilters = { when: null, part: null, free: false, area: null, category: null, words: [] };

export interface PlainArea {
  key: string;
  label: string;
  aliases?: readonly string[];
}

export interface ParseContext {
  areas: readonly PlainArea[];
  /** False when the city's zone is unknown: day and hour words then stay text. */
  timeZoneKnown: boolean;
}

/* ---------------------------------------------------------------------------------------------------------
 * The parser
 * ------------------------------------------------------------------------------------------------------- */

export function plainAreaKey(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function tokenize(text: string): string[] {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9'\- ]+/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^['-]+|['-]+$/g, ""))
    .filter(Boolean);
}

const WEEKDAYS: ReadonlyArray<readonly string[]> = [
  ["sunday", "sun"],
  ["monday", "mon"],
  ["tuesday", "tue", "tues"],
  ["wednesday", "wed"],
  ["thursday", "thu", "thur", "thurs"],
  ["friday", "fri"],
  ["saturday", "sat"],
];
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

type Hit =
  | { type: "when"; when: WhenFilter; part?: PartOfDay }
  | { type: "part"; part: PartOfDay }
  | { type: "free" }
  | { type: "category"; category: CategoryFilter }
  | { type: "word"; word: string }
  | { type: "drop" };

interface Phrase {
  tokens: string[];
  hit: Hit;
}

function phrase(text: string, hit: Hit): Phrase {
  return { tokens: text.split(" "), hit };
}

function cat(id: string, label: string, needles: string[] | null = null): Hit {
  return { type: "category", category: { id, label, needles } };
}

const TIME_PHRASES: Phrase[] = [
  phrase("tonight", { type: "when", when: { kind: "tonight" } }),
  phrase("this evening", { type: "when", when: { kind: "day", ref: "today" }, part: "evening" }),
  phrase("this morning", { type: "when", when: { kind: "day", ref: "today" }, part: "morning" }),
  phrase("this afternoon", { type: "when", when: { kind: "day", ref: "today" }, part: "afternoon" }),
  phrase("today", { type: "when", when: { kind: "day", ref: "today" } }),
  phrase("tomorrow", { type: "when", when: { kind: "day", ref: "tomorrow" } }),
  phrase("this weekend", { type: "when", when: { kind: "weekend" } }),
  phrase("the weekend", { type: "when", when: { kind: "weekend" } }),
  phrase("weekend", { type: "when", when: { kind: "weekend" } }),
  phrase("late night", { type: "part", part: "night" }),
  phrase("morning", { type: "part", part: "morning" }),
  phrase("afternoon", { type: "part", part: "afternoon" }),
  phrase("evening", { type: "part", part: "evening" }),
  phrase("night", { type: "part", part: "night" }),
  phrase("late", { type: "part", part: "night" }),
  ...WEEKDAYS.flatMap((names, day) =>
    names.flatMap((name) => [
      phrase(`this ${name}`, { type: "when", when: { kind: "day", ref: day } }),
      phrase(name, { type: "when", when: { kind: "day", ref: day } }),
    ]),
  ),
];

/** Category ids are the feed's own pill ids (`eat`, `do`, `stay`, `events`, `photo_spots`). */
const OTHER_PHRASES: Phrase[] = [
  phrase("free of charge", { type: "free" }),
  phrase("no cost", { type: "free" }),
  phrase("free", { type: "free" }),

  phrase("live music", cat("events", "Live music", ["music", "jazz", "concert", "band", "gig", "live"])),
  phrase("concert", cat("events", "Live music", ["music", "jazz", "concert", "band", "gig", "live"])),
  phrase("concerts", cat("events", "Live music", ["music", "jazz", "concert", "band", "gig", "live"])),
  phrase("festival", cat("events", "Festival", ["festival", "matsuri"])),
  phrase("festivals", cat("events", "Festival", ["festival", "matsuri"])),
  phrase("events", cat("events", "Events")),
  phrase("event", cat("events", "Events")),
  phrase("shows", cat("events", "Events")),

  phrase("dinner", cat("eat", "Dinner")),
  phrase("lunch", cat("eat", "Lunch")),
  phrase("breakfast", cat("eat", "Breakfast")),
  phrase("brunch", cat("eat", "Brunch")),
  phrase("restaurant", cat("eat", "Eat")),
  phrase("restaurants", cat("eat", "Eat")),
  phrase("food", cat("eat", "Eat")),
  phrase("eat", cat("eat", "Eat")),
  phrase("coffee", cat("eat", "Coffee", ["coffee", "cafe", "kissaten"])),
  phrase("cafe", cat("eat", "Coffee", ["coffee", "cafe", "kissaten"])),
  phrase("cafes", cat("eat", "Coffee", ["coffee", "cafe", "kissaten"])),
  phrase("ramen", cat("eat", "Ramen", ["ramen"])),
  phrase("sushi", cat("eat", "Sushi", ["sushi"])),
  phrase("drinks", cat("eat", "Drinks", ["bar", "izakaya", "sake", "cocktail", "pub"])),
  phrase("bar", cat("eat", "Drinks", ["bar", "izakaya", "sake", "cocktail", "pub"])),
  phrase("bars", cat("eat", "Drinks", ["bar", "izakaya", "sake", "cocktail", "pub"])),

  phrase("hotel", cat("stay", "Stay")),
  phrase("hotels", cat("stay", "Stay")),
  phrase("ryokan", cat("stay", "Stay")),
  phrase("place to stay", cat("stay", "Stay")),

  phrase("photo spot", cat("photo_spots", "Photo spots")),
  phrase("photo spots", cat("photo_spots", "Photo spots")),
  phrase("viewpoint", cat("photo_spots", "Photo spots")),
  phrase("viewpoints", cat("photo_spots", "Photo spots")),

  phrase("things to do", cat("do", "Do")),
  phrase("temple", cat("do", "Temples", ["temple", "shrine"])),
  phrase("temples", cat("do", "Temples", ["temple", "shrine"])),
  phrase("shrine", cat("do", "Temples", ["temple", "shrine"])),
  phrase("shrines", cat("do", "Temples", ["temple", "shrine"])),
  phrase("museum", cat("do", "Museums", ["museum", "gallery"])),
  phrase("museums", cat("do", "Museums", ["museum", "gallery"])),
  phrase("garden", cat("do", "Gardens", ["garden", "park"])),
  phrase("gardens", cat("do", "Gardens", ["garden", "park"])),
  phrase("market", cat("do", "Markets", ["market"])),
  phrase("markets", cat("do", "Markets", ["market"])),
  phrase("hike", cat("do", "Hikes", ["hike", "hiking", "trail", "walk"])),
  phrase("hikes", cat("do", "Hikes", ["hike", "hiking", "trail", "walk"])),

  // Q3: text, never a filter. The chip is the traveler's meaning in one spelling.
  phrase("kid-friendly", { type: "word", word: "kid-friendly" }),
  phrase("kid friendly", { type: "word", word: "kid-friendly" }),
  phrase("with kids", { type: "word", word: "kid-friendly" }),
  phrase("for kids", { type: "word", word: "kid-friendly" }),
  phrase("with children", { type: "word", word: "kid-friendly" }),
  phrase("family-friendly", { type: "word", word: "kid-friendly" }),
  phrase("family friendly", { type: "word", word: "kid-friendly" }),
  phrase("kids", { type: "word", word: "kid-friendly" }),
  phrase("pet-friendly", { type: "word", word: "pet-friendly" }),
  phrase("pet friendly", { type: "word", word: "pet-friendly" }),
  phrase("dog-friendly", { type: "word", word: "pet-friendly" }),
  phrase("dog friendly", { type: "word", word: "pet-friendly" }),
  phrase("with a dog", { type: "word", word: "pet-friendly" }),
  phrase("with my dog", { type: "word", word: "pet-friendly" }),

  phrase("to do", { type: "drop" }),
];

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "of", "for", "to", "in", "on", "at", "by", "near", "around", "with", "from",
  "something", "somewhere", "anything", "anywhere", "some", "any", "me", "my", "i", "we", "us", "our",
  "want", "wants", "looking", "look", "find", "show", "need", "is", "are", "be", "that", "this", "there",
  "place", "places", "thing", "things", "spot", "spots", "here", "it", "can", "go", "going", "where", "what",
  "open", "opened",
]);

/** What a text chip is matched against. */
export const WORD_NEEDLES: Readonly<Record<string, readonly string[]>> = {
  "kid-friendly": ["kid", "child", "family"],
  "pet-friendly": ["pet", "dog"],
};

function sortedPhrases(list: Phrase[]): Phrase[] {
  return [...list].sort((a, b) => b.tokens.length - a.tokens.length);
}

function matchAt(tokens: string[], at: number, candidate: readonly string[]): boolean {
  if (at + candidate.length > tokens.length) return false;
  for (let i = 0; i < candidate.length; i++) if (tokens[at + i] !== candidate[i]) return false;
  return true;
}

/**
 * A sentence into the one filter state. Longest phrase wins. The first day, part of day, area and category
 * found are kept; a second one of the same kind stays in the sentence as text, so nothing is silently dropped.
 */
export function parsePlainQuery(text: string, ctx: ParseContext): PlainFilters {
  const tokens = tokenize(text);
  const out: PlainFilters = { when: null, part: null, free: false, area: null, category: null, words: [] };
  const areaPhrases = [...ctx.areas]
    .flatMap((area) => [area.label, ...(area.aliases ?? [])].map((name) => ({ tokens: tokenize(name), area })))
    .filter((p) => p.tokens.length > 0)
    .sort((a, b) => b.tokens.length - a.tokens.length);
  const phrases = sortedPhrases([...(ctx.timeZoneKnown ? TIME_PHRASES : []), ...OTHER_PHRASES]);
  const addWord = (word: string) => {
    if (!out.words.includes(word)) out.words.push(word);
  };

  let i = 0;
  while (i < tokens.length) {
    const area = areaPhrases.find((p) => matchAt(tokens, i, p.tokens));
    if (area && !out.area) {
      out.area = { key: area.area.key, label: area.area.label };
      i += area.tokens.length;
      continue;
    }
    const found = phrases.find((p) => matchAt(tokens, i, p.tokens));
    if (found) {
      const hit = found.hit;
      let used = true;
      if (hit.type === "when") {
        if (out.when) used = false;
        else {
          out.when = hit.when;
          if (hit.part && !out.part) out.part = hit.part;
        }
      } else if (hit.type === "part") {
        if (out.part) used = false;
        else out.part = hit.part;
      } else if (hit.type === "free") out.free = true;
      else if (hit.type === "category") {
        if (out.category) used = false;
        else out.category = hit.category;
      } else if (hit.type === "word") addWord(hit.word);
      if (used) {
        i += found.tokens.length;
        continue;
      }
    }
    const token = tokens[i];
    if (!STOP_WORDS.has(token) && token.length > 1) addWord(token);
    i += 1;
  }
  // "Tonight" already says the hours; a part of day beside it adds nothing.
  if (out.when?.kind === "tonight") out.part = null;
  return out;
}

/* ---------------------------------------------------------------------------------------------------------
 * City time
 * ------------------------------------------------------------------------------------------------------- */

export interface CityNow {
  /** Days since 1970-01-01, as a calendar day in the city. */
  day: number;
  /** Minutes since the city's midnight. */
  minute: number;
  /** 0 = Sunday. */
  weekday: number;
}

export function dayNumberOf(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? Math.round(t / 86_400_000) : null;
}

export function isoOfDayNumber(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** The city's own clock. Null when the zone is missing or not a zone: there is no device fallback. */
export function cityNow(now: Date, timeZone: string | null | undefined): CityNow | null {
  if (!timeZone) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? NaN);
    const day = dayNumberOf(`${get("year")}-${String(get("month")).padStart(2, "0")}-${String(get("day")).padStart(2, "0")}`);
    const minute = (get("hour") % 24) * 60 + get("minute");
    if (day === null || !Number.isFinite(minute)) return null;
    return { day, minute, weekday: (((day + 4) % 7) + 7) % 7 };
  } catch {
    return null;
  }
}

/** A stretch of city time, in minutes since 1970-01-01 00:00 on the city's own clock. */
export interface TimeInterval {
  start: number;
  end: number;
}

export interface PlainWindow {
  intervals: TimeInterval[];
  /** May an event with a date and no published time match? Never for Tonight or a part of day. */
  dateOnlyOk: boolean;
  /** First and last calendar day the window touches. Null for "that part of any day". */
  firstDay: number | null;
  lastDay: number | null;
  /** Set for "that part of any day": matched on the hour alone. */
  anyDayPart: PartOfDay | null;
}

const DAY = 1440;

function weekendDays(now: CityNow): { first: number; last: number } {
  // Friday to Sunday. On a Friday, Saturday or Sunday it is the weekend already under way.
  if (now.weekday === 5) return { first: now.day, last: now.day + 2 };
  if (now.weekday === 6) return { first: now.day, last: now.day + 1 };
  if (now.weekday === 0) return { first: now.day, last: now.day };
  const toFriday = 5 - now.weekday;
  return { first: now.day + toFriday, last: now.day + toFriday + 2 };
}

export function resolveWhenDays(when: WhenFilter, now: CityNow): { first: number; last: number } {
  if (when.kind === "weekend") return weekendDays(now);
  if (when.kind === "date") {
    const day = dayNumberOf(when.iso) ?? now.day;
    return { first: day, last: day };
  }
  if (when.kind === "tonight") {
    const first = now.minute < TONIGHT_END_MIN ? now.day - 1 : now.day;
    return { first, last: first };
  }
  if (when.ref === "today") return { first: now.day, last: now.day };
  if (when.ref === "tomorrow") return { first: now.day + 1, last: now.day + 1 };
  const ahead = (((when.ref - now.weekday) % 7) + 7) % 7;
  return { first: now.day + ahead, last: now.day + ahead };
}

/** The exact stretch of city time a filter state asks for. Null when it asks for no time at all. */
export function plainWindow(filters: Pick<PlainFilters, "when" | "part">, now: CityNow): PlainWindow | null {
  const { when, part } = filters;
  if (!when && !part) return null;
  if (!when && part) return { intervals: [], dateOnlyOk: false, firstDay: null, lastDay: null, anyDayPart: part };
  const nowAbs = now.day * DAY + now.minute;
  if (when!.kind === "tonight") {
    // Before 4 am the night that began yesterday is still "tonight"; from 4 am it is this evening's.
    const lateNight = now.minute < TONIGHT_END_MIN;
    const evening = lateNight ? now.day - 1 : now.day;
    const start = Math.max(nowAbs, evening * DAY + TONIGHT_START_MIN);
    const end = (evening + 1) * DAY + TONIGHT_END_MIN;
    return { intervals: [{ start, end }], dateOnlyOk: false, firstDay: evening, lastDay: evening, anyDayPart: null };
  }
  const days = resolveWhenDays(when!, now);
  const intervals: TimeInterval[] = [];
  for (let day = days.first; day <= days.last; day++) {
    const span = part ? PART_OF_DAY_WINDOW[part] : { start: 0, end: DAY };
    const start = day * DAY + span.start;
    const end = day * DAY + span.end;
    // What has already passed today is not offered.
    const from = Math.max(start, nowAbs);
    if (from < end) intervals.push({ start: from, end });
  }
  return { intervals, dateOnlyOk: !part, firstDay: days.first, lastDay: days.last, anyDayPart: null };
}

/* ---------------------------------------------------------------------------------------------------------
 * Stored hours
 * ------------------------------------------------------------------------------------------------------- */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export interface HoursRule {
  /** Inclusive months, 0 = January. Null = all year. */
  months: [number, number] | null;
  open: number;
  close: number;
}

/**
 * The hours our fact line states, when they can be read with no guessing: one time range per part, each part
 * for all year or for a stated span of months. Anything else (a closed day, a part with no time) is unknown,
 * and unknown is never "open".
 */
export function parseHoursText(text: string | null | undefined): HoursRule[] | null {
  const raw = String(text ?? "").trim();
  if (!raw) return null;
  if (/\bclosed\b/i.test(raw)) return null;
  if (/^(open )?(24 hours|24\/7|always open|all day)\.?$/i.test(raw)) return [{ months: null, open: 0, close: DAY }];
  const rules: HoursRule[] = [];
  for (const segment of raw.split(/[;.]\s+|;/).map((s) => s.trim()).filter(Boolean)) {
    const time = /(\d{1,2}):(\d{2})\s*[\u2013\u2014-]\s*(\d{1,2}):(\d{2})/.exec(segment);
    if (!time) {
      // A trailing note with no hours of its own ("Autumn viewing Nov 1 to Dec 5") does not undo the parts before it.
      if (rules.length > 0 && !/\d{1,2}:\d{2}/.test(segment)) continue;
      return null;
    }
    const open = Number(time[1]) * 60 + Number(time[2]);
    let close = Number(time[3]) * 60 + Number(time[4]);
    if (open >= DAY || close > DAY + 12 * 60) return null;
    if (close <= open) close += DAY;
    const head = segment.slice(0, time.index);
    const span = /\b([A-Za-z]{3})[a-z]*\s*[\u2013\u2014-]\s*([A-Za-z]{3})[a-z]*\b/.exec(head);
    let months: [number, number] | null = null;
    if (span) {
      const a = MONTHS.indexOf(span[1].toLowerCase());
      const b = MONTHS.indexOf(span[2].toLowerCase());
      if (a < 0 || b < 0) return null;
      months = [a, b];
    }
    rules.push({ months, open, close });
  }
  return rules.length > 0 ? rules : null;
}

function ruleForDay(rules: readonly HoursRule[], day: number): HoursRule | null {
  const month = new Date(day * 86_400_000).getUTCMonth();
  for (const rule of rules) {
    if (!rule.months) return rule;
    const [a, b] = rule.months;
    if (a <= b ? month >= a && month <= b : month >= a || month <= b) return rule;
  }
  return null;
}

function overlap(a: TimeInterval, b: TimeInterval): number {
  return Math.min(a.end, b.end) - Math.max(a.start, b.start);
}

/** Are the stored hours known to cover the window? Unknown hours answer false. */
export function hoursCoverWindow(hoursText: string | null | undefined, window: PlainWindow): boolean {
  const rules = parseHoursText(hoursText);
  if (!rules) return false;
  if (window.anyDayPart) {
    const span = PART_OF_DAY_WINDOW[window.anyDayPart];
    // Any day: every stated season must cover it, or it is not known for the day the traveler means.
    return rules.every((rule) => overlap({ start: rule.open, end: rule.close }, span) >= Math.min(HOURS_COVER_MIN_OVERLAP, span.end - span.start));
  }
  for (const interval of window.intervals) {
    const need = Math.min(HOURS_COVER_MIN_OVERLAP, interval.end - interval.start);
    const firstDay = Math.floor(interval.start / DAY) - 1;
    const lastDay = Math.floor((interval.end - 1) / DAY);
    for (let day = firstDay; day <= lastDay; day++) {
      const rule = ruleForDay(rules, day);
      if (!rule) continue;
      if (overlap({ start: day * DAY + rule.open, end: day * DAY + rule.close }, interval) >= need) return true;
    }
  }
  return false;
}

/* ---------------------------------------------------------------------------------------------------------
 * Items and matching
 * ------------------------------------------------------------------------------------------------------- */

export type PlainItemKind = "place" | "event" | "partner_event" | "listing" | "stay";

export interface PlainItem {
  id: string;
  kind: PlainItemKind;
  title: string;
  /** Description and any other words the item says about itself. */
  text?: string | null;
  tags?: readonly string[];
  areaKey?: string | null;
  areaLabel?: string | null;
  /** The feed's pill id this item sits under. */
  category?: string | null;
  /** An event's first and last local calendar day, and its published start time ("HH:MM"), if any. */
  firstDate?: string | null;
  lastDate?: string | null;
  startTime?: string | null;
  /** Our own fact line: stored hours and admission, and whether that fact line names its source. */
  hoursText?: string | null;
  admissionText?: string | null;
  factSourced?: boolean;
  lat?: number | null;
  lng?: number | null;
}

/**
 * Free = one of OUR places or events whose sourced fact line says admission is free. A partner event and a
 * provider's listing never qualify, whatever price they carry.
 */
export function isSourcedFree(item: PlainItem): boolean {
  if (item.kind !== "place" && item.kind !== "event") return false;
  if (item.factSourced !== true) return false;
  const text = String(item.admissionText ?? "").trim();
  if (!/^free\b/i.test(text)) return false;
  // "Free garden; buildings 300 yen" is not a free visit.
  return !/[\d\u00a5$\u20ac\u00a3]/.test(text);
}

function minutesOf(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(time ?? ""));
  if (!m) return null;
  const minute = Number(m[1]) * 60 + Number(m[2]);
  return minute >= 0 && minute < DAY ? minute : null;
}

export function itemInWindow(item: PlainItem, window: PlainWindow): boolean {
  const first = item.firstDate ? dayNumberOf(item.firstDate) : null;
  if (first === null) {
    // No date: a place. Q6: only when its stored hours are known to cover the window.
    return hoursCoverWindow(item.hoursText, window);
  }
  const last = Math.max(first, (item.lastDate ? dayNumberOf(item.lastDate) : null) ?? first);
  const start = minutesOf(item.startTime);
  if (window.anyDayPart) {
    if (start === null) return false;
    const span = PART_OF_DAY_WINDOW[window.anyDayPart];
    return (start >= span.start && start < span.end) || (start + DAY >= span.start && start + DAY < span.end);
  }
  if (start === null) {
    if (!window.dateOnlyOk || window.firstDay === null || window.lastDay === null) return false;
    return first <= window.lastDay && last >= window.firstDay;
  }
  for (const interval of window.intervals) {
    const fromDay = Math.max(first, Math.floor(interval.start / DAY) - 1);
    const toDay = Math.min(last, Math.floor((interval.end - 1) / DAY));
    for (let day = fromDay; day <= toDay; day++) {
      const at = day * DAY + start;
      if (at >= interval.start && at < interval.end) return true;
    }
  }
  return false;
}

function haystack(item: PlainItem): string {
  return [item.title, item.text ?? "", ...(item.tags ?? [])].join(" \n ").toLowerCase();
}

export function wordNeedles(word: string): readonly string[] {
  const known = WORD_NEEDLES[word];
  if (known) return known;
  // A plural the traveler typed also finds the singular.
  return word.length > 4 && word.endsWith("s") ? [word, word.slice(0, -1)] : [word];
}

export interface SearchContext {
  now: Date;
  /** The city's zone. Null = unknown: a time filter then matches nothing rather than guess. */
  timeZone: string | null | undefined;
}

export function itemMatches(item: PlainItem, filters: PlainFilters, window: PlainWindow | null, timeAsked: boolean): boolean {
  if (timeAsked && (!window || !itemInWindow(item, window))) return false;
  if (filters.free && !isSourcedFree(item)) return false;
  if (filters.area && item.areaKey !== filters.area.key) return false;
  const hay = filters.category?.needles || filters.words.length > 0 ? haystack(item) : "";
  if (filters.category) {
    if (item.category !== filters.category.id) return false;
    if (filters.category.needles && !filters.category.needles.some((needle) => hay.includes(needle))) return false;
  }
  for (const word of filters.words) if (!wordNeedles(word).some((needle) => hay.includes(needle))) return false;
  return true;
}

export function plainFiltersActive(filters: PlainFilters): boolean {
  return !!(filters.when || filters.part || filters.free || filters.area || filters.category || filters.words.length > 0);
}

export function filterPlainItems<T extends PlainItem>(items: readonly T[], filters: PlainFilters, ctx: SearchContext): T[] {
  const timeAsked = !!(filters.when || filters.part);
  const now = timeAsked ? cityNow(ctx.now, ctx.timeZone) : null;
  const window = now ? plainWindow(filters, now) : null;
  return items.filter((item) => itemMatches(item, filters, window, timeAsked));
}

/**
 * The add-a-stop picker: the plan's own day is kept. A dated item must fall on that day; a place with no date
 * is held to its stored hours only when the traveler typed a part of day (a plan day alone is not an hour).
 * With no plan day, the filters apply as typed.
 */
export function filterForPlanDay<T extends PlainItem>(
  items: readonly T[],
  filters: PlainFilters,
  planDay: { iso: string; label: string } | null,
  ctx: SearchContext,
): T[] {
  if (!planDay || filters.when) return filterPlainItems(items, filters, ctx);
  const onDay: PlainFilters = { ...filters, when: { kind: "date", iso: planDay.iso, label: planDay.label } };
  const dated = new Set(filterPlainItems(items.filter((i) => !!i.firstDate), onDay, ctx).map((i) => i.id));
  const undated = new Set(filterPlainItems(items.filter((i) => !i.firstDate), filters.part ? onDay : filters, ctx).map((i) => i.id));
  return items.filter((i) => dated.has(i.id) || undated.has(i.id));
}

/* ---------------------------------------------------------------------------------------------------------
 * Chips, labels and the one-state sync with the quick filters
 * ------------------------------------------------------------------------------------------------------- */

export type PlainChipId = "when" | "free" | "area" | "category" | `word:${string}`;

export interface PlainChip {
  id: PlainChipId;
  /** A filter we understood, or the traveler's own word searched as text. */
  kind: "filter" | "text";
  label: string;
}

const PART_LABEL: Readonly<Record<PartOfDay, string>> = { morning: "morning", afternoon: "afternoon", evening: "evening", night: "night" };

function capital(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function dayWord(when: WhenFilter): string {
  if (when.kind === "tonight") return "Tonight";
  if (when.kind === "weekend") return "This weekend";
  if (when.kind === "date") return when.label;
  if (when.ref === "today") return "Today";
  if (when.ref === "tomorrow") return "Tomorrow";
  return WEEKDAY_NAMES[when.ref];
}

/** "Saturday evening", "Tonight", "This weekend", "Evening". */
export function whenLabel(filters: Pick<PlainFilters, "when" | "part">): string | null {
  if (!filters.when && !filters.part) return null;
  if (!filters.when) return capital(PART_LABEL[filters.part!]);
  const day = dayWord(filters.when);
  return filters.part ? `${day} ${PART_LABEL[filters.part]}` : day;
}

export function plainChips(filters: PlainFilters): PlainChip[] {
  const chips: PlainChip[] = [];
  const when = whenLabel(filters);
  if (when) chips.push({ id: "when", kind: "filter", label: when });
  if (filters.free) chips.push({ id: "free", kind: "filter", label: "Free" });
  if (filters.area) chips.push({ id: "area", kind: "filter", label: filters.area.label });
  if (filters.category) chips.push({ id: "category", kind: "filter", label: filters.category.label });
  for (const word of filters.words) chips.push({ id: `word:${word}`, kind: "text", label: word });
  return chips;
}

export function removePlainChip(filters: PlainFilters, id: PlainChipId): PlainFilters {
  if (id === "when") return { ...filters, when: null, part: null };
  if (id === "free") return { ...filters, free: false };
  if (id === "area") return { ...filters, area: null };
  if (id === "category") return { ...filters, category: null };
  const word = id.slice("word:".length);
  return { ...filters, words: filters.words.filter((w) => w !== word) };
}

export type QuickFilterId = "tonight" | "weekend" | "free";

/** Which quick filters are lit. Read from the same state the chips are drawn from. */
export function quickFilterState(filters: PlainFilters): Record<QuickFilterId, boolean> {
  return {
    tonight: filters.when?.kind === "tonight",
    weekend: filters.when?.kind === "weekend",
    free: filters.free,
  };
}

/** A quick filter press. Tonight and This weekend replace whatever day the search held. */
export function toggleQuickFilter(filters: PlainFilters, id: QuickFilterId): PlainFilters {
  const lit = quickFilterState(filters)[id];
  if (id === "free") return { ...filters, free: !lit };
  if (lit) return { ...filters, when: null, part: null };
  return { ...filters, when: { kind: id }, part: id === "tonight" ? null : null };
}

/** A category pill press. The same pill again clears it. */
export function setPlainCategory(filters: PlainFilters, category: { id: string; label: string } | null): PlainFilters {
  if (!category) return { ...filters, category: null };
  // A pill is the whole category: it replaces a narrower kind the search had read.
  return { ...filters, category: { id: category.id, label: filters.category?.id === category.id && !filters.category.needles ? filters.category.label : category.label, needles: null } };
}

/** Which matched parts a result is shown with ("Matches: Saturday evening, free, Gion"). */
export function matchParts(filters: PlainFilters): string[] {
  const parts: string[] = [];
  const when = whenLabel(filters);
  if (when) parts.push(when);
  if (filters.free) parts.push("free");
  if (filters.area) parts.push(filters.area.label);
  if (filters.category) parts.push(filters.category.label.toLowerCase());
  for (const word of filters.words) parts.push(word);
  return parts;
}

/* ---------------------------------------------------------------------------------------------------------
 * The lines under the chips
 * ------------------------------------------------------------------------------------------------------- */

function clock(minute: number): string {
  const m = ((minute % DAY) + DAY) % DAY;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mm === 0 ? `${h12} ${suffix}` : `${h12}:${String(mm).padStart(2, "0")} ${suffix}`;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function shortDate(day: number, withWeekday = false): string {
  const d = new Date(day * 86_400_000);
  const base = `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
  return withWeekday ? `${WEEKDAY_SHORT[d.getUTCDay()]} ${base}` : base;
}

export interface PlainTimeLines {
  /** "Evening is 5 pm to 10 pm, Kyoto time." */
  hours: string | null;
  /** "Saturday is 10 Apr." */
  date: string | null;
}

/** What the time chip means, said out loud. Both null when no time was asked or the city's zone is unknown. */
export function plainTimeLines(filters: Pick<PlainFilters, "when" | "part">, ctx: SearchContext, cityName: string): PlainTimeLines {
  if (!filters.when && !filters.part) return { hours: null, date: null };
  const now = cityNow(ctx.now, ctx.timeZone);
  if (!now) return { hours: null, date: null };
  let hours: string | null = null;
  if (filters.when?.kind === "tonight") hours = `Tonight is ${clock(TONIGHT_START_MIN)} to ${clock(TONIGHT_END_MIN)}, ${cityName} time.`;
  else if (filters.part) {
    const span = PART_OF_DAY_WINDOW[filters.part];
    hours = `${capital(PART_LABEL[filters.part])} is ${clock(span.start)} to ${clock(span.end)}, ${cityName} time.`;
  }
  let date: string | null = null;
  if (filters.when) {
    const days = resolveWhenDays(filters.when, now);
    if (filters.when.kind === "weekend") {
      date = days.first === days.last ? `This weekend is ${shortDate(days.first, true)}.` : `This weekend is ${shortDate(days.first, true)} to ${shortDate(days.last, true)}.`;
    } else date = `${dayWord(filters.when)} is ${shortDate(days.first)}.`;
  }
  return { hours, date };
}

/* ---------------------------------------------------------------------------------------------------------
 * Nothing matches everything
 * ------------------------------------------------------------------------------------------------------- */

export type RelaxationKind = "part" | "day" | "when" | "free" | "area" | "category" | "word";

export interface Relaxation {
  kind: RelaxationKind;
  /** The word, for a text chip. */
  word?: string;
  /** What the dropped part was called ("Gion", "Free", "evening"). */
  dropped: string;
  /** The filters with only this part dropped. */
  filters: PlainFilters;
  count: number;
}

function singleRemovals(filters: PlainFilters): Array<Omit<Relaxation, "count">> {
  const out: Array<Omit<Relaxation, "count">> = [];
  if (filters.area) out.push({ kind: "area", dropped: filters.area.label, filters: { ...filters, area: null } });
  if (filters.free) out.push({ kind: "free", dropped: "Free", filters: { ...filters, free: false } });
  if (filters.when && filters.part) {
    out.push({ kind: "part", dropped: capital(PART_LABEL[filters.part]), filters: { ...filters, part: null } });
    out.push({ kind: "day", dropped: dayWord(filters.when), filters: { ...filters, when: null } });
  } else if (filters.when || filters.part) {
    out.push({ kind: "when", dropped: whenLabel(filters) ?? "", filters: { ...filters, when: null, part: null } });
  }
  if (filters.category) out.push({ kind: "category", dropped: filters.category.label, filters: { ...filters, category: null } });
  for (const word of filters.words) out.push({ kind: "word", word, dropped: word, filters: { ...filters, words: filters.words.filter((w) => w !== word) } });
  return out;
}

/**
 * What dropping each ONE part would find. Removals that still find nothing are left out; the rest are sorted
 * by how much they find, most first (ties keep the order area, free, time, category, words).
 */
export function plainRelaxations(items: readonly PlainItem[], filters: PlainFilters, ctx: SearchContext): Relaxation[] {
  return singleRemovals(filters)
    .map((removal, order) => ({ ...removal, count: filterPlainItems(items, removal.filters, ctx).length, order }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .map(({ order: _order, ...rest }) => rest);
}

/** "Nothing free for live music on Saturday evening in Gion." */
export function nothingHeadline(filters: PlainFilters): string {
  const parts: string[] = ["Nothing"];
  if (filters.free) parts.push("free");
  if (filters.category) parts.push(`for ${filters.category.label.toLowerCase()}`);
  if (filters.words.length > 0) parts.push(`matching ${filters.words.map((w) => `"${w}"`).join(" and ")}`);
  if (filters.when) {
    const day = dayWord(filters.when);
    const part = filters.part ? ` ${PART_LABEL[filters.part]}` : "";
    if (filters.when.kind === "tonight") parts.push("tonight");
    else if (filters.when.kind === "weekend") parts.push(`this weekend${part}`);
    else if (filters.when.kind === "date") parts.push(`on ${day}${part}`);
    else if (filters.when.ref === "today" || filters.when.ref === "tomorrow") parts.push(`${day.toLowerCase()}${part}`);
    else parts.push(`on ${day}${part}`);
  } else if (filters.part) parts.push(`in the ${PART_LABEL[filters.part]}`);
  if (filters.area) parts.push(`in ${filters.area.label}`);
  return parts.length === 1 ? "Nothing matches." : `${parts.join(" ")}.`;
}
