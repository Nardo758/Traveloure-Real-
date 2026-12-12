/**
 * Plain-language search: the parser, the city-time windows and the filter engine. Pure; no network, no database.
 *
 * Run: npx tsx --test shared/plain-language-search.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_PLAIN_FILTERS,
  cityNow,
  dayNumberOf,
  filterForPlanDay,
  filterPlainItems,
  hoursCoverWindow,
  isSourcedFree,
  isoOfDayNumber,
  matchParts,
  nothingHeadline,
  parseHoursText,
  parsePlainQuery,
  plainChips,
  plainFiltersActive,
  plainRelaxations,
  plainTimeLines,
  plainWindow,
  quickFilterState,
  removePlainChip,
  setPlainCategory,
  toggleQuickFilter,
  whenLabel,
  type ParseContext,
  type PlainFilters,
  type PlainItem,
} from "./plain-language-search";

const DASH = String.fromCharCode(0x2013);
const TOKYO = "Asia/Tokyo";
/** Wednesday 7 Apr 2027, 10:00 in Kyoto. Saturday is 10 Apr; the weekend is Fri 9 to Sun 11. */
const WED_10AM = new Date("2027-04-07T01:00:00Z");
const at = (isoLocal: string) => new Date(`${isoLocal}:00+09:00`);
const CTX: ParseContext = {
  areas: [
    { key: "gion", label: "Gion" },
    { key: "higashiyama", label: "Higashiyama", aliases: ["east hills"] },
    { key: "downtown", label: "Downtown", aliases: ["kawaramachi"] },
  ],
  timeZoneKnown: true,
};
const parse = (text: string, ctx: ParseContext = CTX) => parsePlainQuery(text, ctx);
const search = (items: readonly PlainItem[], filters: PlainFilters, now = WED_10AM, timeZone: string | null = TOKYO) =>
  filterPlainItems(items, filters, { now, timeZone }).map((i) => i.id);
const mins = (day: string, hhmm: string) => dayNumberOf(day)! * 1440 + Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe("the parser", () => {
  it("reads a day and a part of day, and keeps a leftover word as text", () => {
    const f = parse("something fun Saturday night");
    assert.deepEqual(f.when, { kind: "day", ref: 6 });
    assert.equal(f.part, "night");
    assert.deepEqual(f.words, ["fun"]);
    assert.equal(whenLabel(f), "Saturday night");
  });

  it("reads Tonight, Free and a narrower kind of event", () => {
    const f = parse("free live music tonight");
    assert.deepEqual(f.when, { kind: "tonight" });
    assert.equal(f.part, null);
    assert.equal(f.free, true);
    assert.equal(f.category?.id, "events");
    assert.equal(f.category?.label, "Live music");
    assert.ok(f.category?.needles?.includes("jazz"));
    assert.deepEqual(f.words, []);
  });

  it("reads an area by its name or an alias, with the word before it dropped", () => {
    const f = parse("quiet dinner near Gion");
    assert.deepEqual(f.area, { key: "gion", label: "Gion" });
    assert.equal(f.category?.id, "eat");
    assert.equal(f.category?.label, "Dinner");
    assert.equal(f.category?.needles, null);
    assert.deepEqual(f.words, ["quiet"]);
    assert.deepEqual(parse("temples in the east hills").area, { key: "higashiyama", label: "Higashiyama" });
  });

  it("keeps kid-friendly, pet-friendly and quiet as text, never as a filter", () => {
    for (const text of ["dinner with kids", "kid friendly dinner", "family-friendly dinner"]) {
      const f = parse(text);
      assert.deepEqual(f.words, ["kid-friendly"], text);
      assert.equal(f.category?.id, "eat");
    }
    assert.deepEqual(parse("pet friendly cafe").words, ["pet-friendly"]);
    assert.deepEqual(parse("somewhere quiet with my dog").words, ["quiet", "pet-friendly"]);
    const chips = plainChips(parse("quiet dinner with kids near gion"));
    assert.deepEqual(
      chips.map((c) => [c.kind, c.label]),
      [["filter", "Gion"], ["filter", "Dinner"], ["text", "quiet"], ["text", "kid-friendly"]],
    );
  });

  it("reads this weekend, tomorrow, and a part of day on its own", () => {
    assert.deepEqual(parse("free this weekend").when, { kind: "weekend" });
    assert.equal(parse("free this weekend").free, true);
    assert.deepEqual(parse("tomorrow morning").when, { kind: "day", ref: "tomorrow" });
    assert.equal(parse("tomorrow morning").part, "morning");
    const evening = parse("open this evening");
    assert.deepEqual(evening.when, { kind: "day", ref: "today" });
    assert.equal(evening.part, "evening");
    assert.deepEqual(evening.words, []);
    assert.equal(parse("evening jazz").when, null);
    assert.equal(parse("evening jazz").part, "evening");
  });

  it("drops filler words and never makes a chip of them", () => {
    const f = parse("show me something to do in the");
    assert.deepEqual(f, EMPTY_PLAIN_FILTERS);
    assert.equal(plainFiltersActive(f), false);
  });

  it("keeps a second day or category as text rather than dropping it", () => {
    const f = parse("saturday or sunday dinner or ramen");
    assert.deepEqual(f.when, { kind: "day", ref: 6 });
    assert.equal(f.category?.label, "Dinner");
    assert.deepEqual(f.words, ["sunday", "ramen"]);
  });

  it("with no city zone, day and hour words are not turned into filters", () => {
    const f = parse("free jazz saturday night", { ...CTX, timeZoneKnown: false });
    assert.equal(f.when, null);
    assert.equal(f.part, null);
    assert.equal(f.free, true);
    assert.deepEqual(f.words, ["jazz", "saturday", "night"]);
    assert.ok(!plainChips(f).some((c) => c.id === "when"));
  });

  it("is the same answer every time", () => {
    assert.deepEqual(parse("Free LIVE music, Saturday night in GION!"), parse("free live music saturday night in gion"));
  });
});

describe("city time", () => {
  it("reads the city's clock, not the device's, and has no fallback zone", () => {
    const now = cityNow(WED_10AM, TOKYO)!;
    assert.equal(isoOfDayNumber(now.day), "2027-04-07");
    assert.equal(now.minute, 600);
    assert.equal(now.weekday, 3);
    // The same instant is still Tuesday evening in Los Angeles.
    assert.equal(isoOfDayNumber(cityNow(WED_10AM, "America/Los_Angeles")!.day), "2027-04-06");
    assert.equal(cityNow(WED_10AM, null), null);
    assert.equal(cityNow(WED_10AM, "Not/AZone"), null);
  });

  it("Tonight is max(now, 5 pm) to 4 am", () => {
    const morning = plainWindow({ when: { kind: "tonight" }, part: null }, cityNow(WED_10AM, TOKYO)!)!;
    assert.deepEqual(morning.intervals, [{ start: mins("2027-04-07", "17:00"), end: mins("2027-04-08", "04:00") }]);
    assert.equal(morning.dateOnlyOk, false);
    const late = plainWindow({ when: { kind: "tonight" }, part: null }, cityNow(at("2027-04-07T21:30"), TOKYO)!)!;
    assert.deepEqual(late.intervals, [{ start: mins("2027-04-07", "21:30"), end: mins("2027-04-08", "04:00") }]);
  });

  it("before 4 am it is still last night; from 4 am Tonight is the coming evening", () => {
    const small = plainWindow({ when: { kind: "tonight" }, part: null }, cityNow(at("2027-04-08T02:15"), TOKYO)!)!;
    assert.deepEqual(small.intervals, [{ start: mins("2027-04-08", "02:15"), end: mins("2027-04-08", "04:00") }]);
    const rolled = plainWindow({ when: { kind: "tonight" }, part: null }, cityNow(at("2027-04-08T04:00"), TOKYO)!)!;
    assert.deepEqual(rolled.intervals, [{ start: mins("2027-04-08", "17:00"), end: mins("2027-04-09", "04:00") }]);
  });

  it("This weekend is Friday to Sunday, and the weekend under way from Friday on", () => {
    const wed = plainWindow({ when: { kind: "weekend" }, part: null }, cityNow(WED_10AM, TOKYO)!)!;
    assert.equal(isoOfDayNumber(wed.firstDay!), "2027-04-09");
    assert.equal(isoOfDayNumber(wed.lastDay!), "2027-04-11");
    assert.equal(wed.dateOnlyOk, true);
    const sat = plainWindow({ when: { kind: "weekend" }, part: null }, cityNow(at("2027-04-10T09:00"), TOKYO)!)!;
    assert.equal(isoOfDayNumber(sat.firstDay!), "2027-04-10");
    assert.equal(isoOfDayNumber(sat.lastDay!), "2027-04-11");
    const sun = plainWindow({ when: { kind: "weekend" }, part: null }, cityNow(at("2027-04-11T23:00"), TOKYO)!)!;
    assert.equal(isoOfDayNumber(sun.firstDay!), "2027-04-11");
    assert.equal(isoOfDayNumber(sun.lastDay!), "2027-04-11");
  });

  it("the hour windows are morning 6 to 12, afternoon 12 to 5, evening 5 to 10, night 8 pm to 2 am", () => {
    const now = cityNow(WED_10AM, TOKYO)!;
    const win = (part: "morning" | "afternoon" | "evening" | "night") => plainWindow({ when: { kind: "day", ref: 6 }, part }, now)!.intervals[0];
    assert.deepEqual(win("morning"), { start: mins("2027-04-10", "06:00"), end: mins("2027-04-10", "12:00") });
    assert.deepEqual(win("afternoon"), { start: mins("2027-04-10", "12:00"), end: mins("2027-04-10", "17:00") });
    assert.deepEqual(win("evening"), { start: mins("2027-04-10", "17:00"), end: mins("2027-04-10", "22:00") });
    assert.deepEqual(win("night"), { start: mins("2027-04-10", "20:00"), end: mins("2027-04-11", "02:00") });
  });

  it("a weekday is its next occurrence, today included, and the past part of today is not offered", () => {
    const now = cityNow(WED_10AM, TOKYO)!;
    assert.equal(isoOfDayNumber(plainWindow({ when: { kind: "day", ref: 3 }, part: null }, now)!.firstDay!), "2027-04-07");
    assert.equal(isoOfDayNumber(plainWindow({ when: { kind: "day", ref: 2 }, part: null }, now)!.firstDay!), "2027-04-13");
    assert.deepEqual(plainWindow({ when: { kind: "day", ref: "today" }, part: "morning" }, now)!.intervals, [
      { start: mins("2027-04-07", "10:00"), end: mins("2027-04-07", "12:00") },
    ]);
    // 1 pm: this morning has gone.
    assert.deepEqual(plainWindow({ when: { kind: "day", ref: "today" }, part: "morning" }, cityNow(at("2027-04-07T13:00"), TOKYO)!)!.intervals, []);
  });

  it("says the hours and the date it used, in the city's name", () => {
    const ctx = { now: WED_10AM, timeZone: TOKYO };
    assert.deepEqual(plainTimeLines(parse("saturday evening"), ctx, "Kyoto"), {
      hours: "Evening is 5 pm to 10 pm, Kyoto time.",
      date: "Saturday is 10 Apr.",
    });
    assert.deepEqual(plainTimeLines(parse("tonight"), ctx, "Kyoto"), { hours: "Tonight is 5 pm to 4 am, Kyoto time.", date: "Tonight is 7 Apr." });
    assert.deepEqual(plainTimeLines(parse("this weekend"), ctx, "Kyoto"), { hours: null, date: "This weekend is Fri 9 Apr to Sun 11 Apr." });
    assert.equal(plainTimeLines(parse("saturday night"), ctx, "Kyoto").hours, "Night is 8 pm to 2 am, Kyoto time.");
    assert.deepEqual(plainTimeLines(parse("saturday"), { now: WED_10AM, timeZone: null }, "Kyoto"), { hours: null, date: null });
  });
});

const EVENTS: PlainItem[] = [
  { id: "sat-evening", kind: "event", title: "Gion lantern walk", areaKey: "gion", category: "events", firstDate: "2027-04-10", startTime: "18:00" },
  { id: "sat-late", kind: "event", title: "Late jazz set", text: "live jazz", areaKey: "downtown", category: "events", firstDate: "2027-04-10", startTime: "23:30" },
  { id: "sat-morning", kind: "event", title: "Flea market", areaKey: "higashiyama", category: "events", firstDate: "2027-04-10", startTime: "08:00" },
  { id: "sat-dateonly", kind: "event", title: "Spring festival", areaKey: "gion", category: "events", firstDate: "2027-04-10" },
  { id: "wed-evening", kind: "event", title: "Wednesday concert", text: "live music", areaKey: "gion", category: "events", firstDate: "2027-04-07", startTime: "19:00" },
  { id: "wed-dateonly", kind: "event", title: "Midweek fair", areaKey: "gion", category: "events", firstDate: "2027-04-07" },
  { id: "thu-early", kind: "event", title: "Thursday 1 am set", areaKey: "downtown", category: "events", firstDate: "2027-04-08", startTime: "01:00" },
  { id: "run", kind: "event", title: "Blossom nights", areaKey: "gion", category: "events", firstDate: "2027-04-05", lastDate: "2027-04-12", startTime: "18:30" },
  { id: "mon", kind: "event", title: "Monday talk", areaKey: "downtown", category: "events", firstDate: "2027-04-12", startTime: "18:00" },
];

describe("events in a window", () => {
  it("Tonight takes timed events from 5 pm to 4 am and never a date-only event", () => {
    assert.deepEqual(search(EVENTS, parse("tonight")), ["wed-evening", "thu-early", "run"]);
    assert.ok(!search(EVENTS, parse("tonight")).includes("wed-dateonly"));
  });

  it("Tonight after 4 am the next day no longer holds last night's events", () => {
    assert.deepEqual(search(EVENTS, parse("tonight"), at("2027-04-08T00:30")), ["thu-early"]);
    // 2 am: the 1 am set has begun, and nothing else starts before 4 am.
    assert.deepEqual(search(EVENTS, parse("tonight"), at("2027-04-08T02:00")), []);
    assert.deepEqual(search(EVENTS, parse("tonight"), at("2027-04-08T04:30")), ["run"]);
  });

  it("This weekend takes Friday to Sunday, date-only events included", () => {
    assert.deepEqual(search(EVENTS, parse("this weekend")), ["sat-evening", "sat-late", "sat-morning", "sat-dateonly", "run"]);
  });

  it("a day takes that day's events, date-only included; a part of day takes timed events only", () => {
    assert.deepEqual(search(EVENTS, parse("saturday")), ["sat-evening", "sat-late", "sat-morning", "sat-dateonly", "run"]);
    assert.deepEqual(search(EVENTS, parse("saturday evening")), ["sat-evening", "run"]);
    assert.deepEqual(search(EVENTS, parse("saturday night")), ["sat-late"]);
    assert.deepEqual(search(EVENTS, parse("saturday morning")), ["sat-morning"]);
  });

  it("a part of day alone is that part of any day", () => {
    assert.deepEqual(search(EVENTS, parse("evening")), ["sat-evening", "wed-evening", "run", "mon"]);
  });

  it("with no city zone a time filter finds nothing rather than guess", () => {
    assert.deepEqual(search(EVENTS, { ...EMPTY_PLAIN_FILTERS, when: { kind: "tonight" } }, WED_10AM, null), []);
  });

  it("the device's zone never moves the answer", () => {
    // 7 Apr 23:30 in Kyoto is 7 Apr 07:30 in Los Angeles. The Kyoto answer is what counts.
    const lateKyoto = at("2027-04-07T23:30");
    assert.deepEqual(search(EVENTS, parse("tonight"), lateKyoto, TOKYO), ["thu-early"]);
    assert.deepEqual(search(EVENTS, parse("today"), lateKyoto, TOKYO), ["wed-dateonly"]);
  });
});

describe("free", () => {
  const base = { title: "x", areaKey: "gion", category: "do" } as const;
  const ITEMS: PlainItem[] = [
    { ...base, id: "sourced-free", kind: "place", admissionText: "Free", factSourced: true },
    { ...base, id: "sourced-free-admission", kind: "place", admissionText: "Free admission", factSourced: true },
    { ...base, id: "unsourced-free", kind: "place", admissionText: "Free", factSourced: false },
    { ...base, id: "paid", kind: "place", admissionText: "Adult 1,000 yen", factSourced: true },
    { ...base, id: "partly-free", kind: "place", admissionText: "Free garden; buildings 300 yen", factSourced: true },
    { ...base, id: "no-fact", kind: "place" },
    { ...base, id: "fever-zero", kind: "partner_event", admissionText: "Free", factSourced: true, firstDate: "2027-04-10" },
    { ...base, id: "provider-zero", kind: "listing", admissionText: "Free", factSourced: true },
  ];

  it("is an explicit, sourced free-admission fact on our own content only", () => {
    assert.deepEqual(ITEMS.filter(isSourcedFree).map((i) => i.id), ["sourced-free", "sourced-free-admission"]);
  });

  it("never a partner event's zero price or a provider's zero-priced listing", () => {
    const found = search(ITEMS, { ...EMPTY_PLAIN_FILTERS, free: true });
    assert.deepEqual(found, ["sourced-free", "sourced-free-admission"]);
    assert.ok(!found.includes("fever-zero"));
    assert.ok(!found.includes("provider-zero"));
  });
});

describe("places with no date", () => {
  it("reads only hours it can read without guessing", () => {
    assert.deepEqual(parseHoursText(`9:00${DASH}17:00`), [{ months: null, open: 540, close: 1020 }]);
    assert.deepEqual(parseHoursText(`Garden 8:30${DASH}17:00, last entry 16:50 (opens 7:30 Nov 14${DASH}30)`), [{ months: null, open: 510, close: 1020 }]);
    assert.deepEqual(parseHoursText(`Mar${DASH}Nov 8:30${DASH}17:00; Dec${DASH}Feb 9:00${DASH}16:30. Autumn viewing Nov 1 ${DASH} Dec 5, 2026`), [
      { months: [2, 10], open: 510, close: 1020 },
      { months: [11, 1], open: 540, close: 990 },
    ]);
    assert.deepEqual(parseHoursText("Open 24 hours"), [{ months: null, open: 0, close: 1440 }]);
    assert.deepEqual(parseHoursText(`18:00${DASH}2:00`), [{ months: null, open: 1080, close: 1560 }]);
    assert.equal(parseHoursText(`9:00${DASH}17:00, closed Mondays`), null);
    assert.equal(parseHoursText("Daylight hours"), null);
    assert.equal(parseHoursText(null), null);
    assert.equal(parseHoursText(""), null);
  });

  const PLACES: PlainItem[] = [
    { id: "day-garden", kind: "place", title: "Garden", category: "do", hoursText: `8:30${DASH}17:00` },
    { id: "late-bar", kind: "place", title: "Bar", category: "eat", hoursText: `18:00${DASH}2:00` },
    { id: "always", kind: "place", title: "Shrine grounds", category: "do", hoursText: "Open 24 hours" },
    { id: "unknown", kind: "place", title: "Tea house", category: "eat" },
    { id: "unreadable", kind: "place", title: "Temple", category: "do", hoursText: "Daylight hours" },
    { id: "closed-day", kind: "place", title: "Museum", category: "do", hoursText: `9:00${DASH}17:00, closed Mondays` },
    { id: "listing", kind: "listing", title: "Tea ceremony", category: "services" },
  ];

  it("is in a timed search only when its stored hours are known to cover the window", () => {
    assert.deepEqual(search(PLACES, parse("saturday evening")), ["late-bar", "always"]);
    assert.deepEqual(search(PLACES, parse("saturday morning")), ["day-garden", "always"]);
    assert.deepEqual(search(PLACES, parse("saturday night")), ["late-bar", "always"]);
    assert.deepEqual(search(PLACES, parse("tonight")), ["late-bar", "always"]);
    assert.deepEqual(search(PLACES, parse("saturday")), ["day-garden", "late-bar", "always"]);
  });

  it("a place with unknown, unreadable or closed-day hours is left out, and so is a listing", () => {
    const found = search(PLACES, parse("this weekend"));
    for (const id of ["unknown", "unreadable", "closed-day", "listing"]) assert.ok(!found.includes(id), id);
  });

  it("with no time asked, every place is in", () => {
    assert.equal(search(PLACES, EMPTY_PLAIN_FILTERS).length, PLACES.length);
  });

  it("uses the season the day falls in", () => {
    const seasonal: PlainItem = { id: "s", kind: "place", title: "Villa", hoursText: `Mar${DASH}Nov 8:30${DASH}17:00; Dec${DASH}Feb 9:00${DASH}12:00` };
    const window = (iso: string) => plainWindow({ when: { kind: "day", ref: "today" }, part: "afternoon" }, cityNow(at(`${iso}T08:00`), TOKYO)!)!;
    assert.equal(hoursCoverWindow(seasonal.hoursText, window("2027-04-07")), true);
    assert.equal(hoursCoverWindow(seasonal.hoursText, window("2027-01-12")), false);
  });
});

describe("area, category and text", () => {
  const ITEMS: PlainItem[] = [
    { id: "gion-dinner", kind: "place", title: "Gion Karyo", text: "A quiet kaiseki room", areaKey: "gion", category: "eat" },
    { id: "gion-ramen", kind: "place", title: "Loud ramen bar", areaKey: "gion", category: "eat", tags: ["ramen"] },
    { id: "downtown-dinner", kind: "place", title: "Quiet soba", areaKey: "downtown", category: "eat" },
    { id: "gion-temple", kind: "place", title: "Kennin-ji temple", text: "Families with children welcome", areaKey: "gion", category: "do" },
    { id: "gion-jazz", kind: "event", title: "Jazz at the teahouse", areaKey: "gion", category: "events", firstDate: "2027-04-10", startTime: "19:00" },
    { id: "gion-talk", kind: "event", title: "History talk", areaKey: "gion", category: "events", firstDate: "2027-04-10", startTime: "19:00" },
  ];

  it("an area is the item's own area, a category its own pill, and a narrower kind needs its words", () => {
    assert.deepEqual(search(ITEMS, parse("dinner near gion")), ["gion-dinner", "gion-ramen"]);
    assert.deepEqual(search(ITEMS, parse("quiet dinner near gion")), ["gion-dinner"]);
    assert.deepEqual(search(ITEMS, parse("ramen")), ["gion-ramen"]);
    assert.deepEqual(search(ITEMS, parse("live music saturday evening in gion")), ["gion-jazz"]);
    assert.deepEqual(search(ITEMS, parse("events saturday evening in gion")), ["gion-jazz", "gion-talk"]);
  });

  it("kid-friendly is matched as text only, against words the item itself uses", () => {
    assert.deepEqual(search(ITEMS, parse("temples with kids")), ["gion-temple"]);
    assert.deepEqual(search(ITEMS, parse("dinner with kids")), []);
  });

  it("names what each result matched", () => {
    assert.deepEqual(matchParts(parse("free live music saturday evening in gion with kids")), ["Saturday evening", "free", "Gion", "live music", "kid-friendly"]);
  });
});

describe("one state for chips and quick filters", () => {
  it("typing free, tonight or this weekend lights the quick filter", () => {
    assert.deepEqual(quickFilterState(parse("free jazz tonight")), { tonight: true, weekend: false, free: true });
    assert.deepEqual(quickFilterState(parse("this weekend")), { tonight: false, weekend: true, free: false });
    assert.deepEqual(quickFilterState(parse("saturday evening")), { tonight: false, weekend: false, free: false });
  });

  it("a quick filter press adds the same chip the words would, and pressing it again removes it", () => {
    const pressed = toggleQuickFilter(EMPTY_PLAIN_FILTERS, "free");
    assert.deepEqual(pressed, parse("free"));
    assert.deepEqual(plainChips(pressed), [{ id: "free", kind: "filter", label: "Free" }]);
    assert.deepEqual(toggleQuickFilter(pressed, "free"), EMPTY_PLAIN_FILTERS);
    assert.deepEqual(toggleQuickFilter(EMPTY_PLAIN_FILTERS, "tonight"), parse("tonight"));
    assert.deepEqual(toggleQuickFilter(EMPTY_PLAIN_FILTERS, "weekend"), parse("this weekend"));
  });

  it("removing the chip turns the quick filter off, and the other way round", () => {
    const f = parse("free dinner tonight in gion");
    assert.equal(quickFilterState(removePlainChip(f, "free")).free, false);
    assert.equal(quickFilterState(removePlainChip(f, "when")).tonight, false);
    assert.ok(!plainChips(toggleQuickFilter(f, "free")).some((c) => c.id === "free"));
    assert.ok(!plainChips(toggleQuickFilter(f, "tonight")).some((c) => c.id === "when"));
  });

  it("Tonight and This weekend replace the day the search held; there is one day at a time", () => {
    const f = toggleQuickFilter(parse("saturday evening jazz"), "weekend");
    assert.deepEqual(f.when, { kind: "weekend" });
    assert.equal(f.part, null);
    assert.equal(plainChips(f).filter((c) => c.id === "when").length, 1);
    assert.deepEqual(toggleQuickFilter(f, "tonight").when, { kind: "tonight" });
  });

  it("a category pill and a category chip are the same state", () => {
    const pill = setPlainCategory(EMPTY_PLAIN_FILTERS, { id: "eat", label: "Eat" });
    assert.deepEqual(plainChips(pill), [{ id: "category", kind: "filter", label: "Eat" }]);
    assert.equal(setPlainCategory(pill, null).category, null);
    assert.equal(removePlainChip(parse("dinner"), "category").category, null);
    // The pill keeps the traveler's own word for the same category, and widens a narrower kind.
    assert.equal(setPlainCategory(parse("dinner"), { id: "eat", label: "Eat" }).category?.label, "Dinner");
    assert.deepEqual(setPlainCategory(parse("ramen"), { id: "eat", label: "Eat" }).category, { id: "eat", label: "Eat", needles: null });
  });

  it("removing a text chip drops only that word", () => {
    const f = removePlainChip(parse("quiet dinner with kids"), "word:quiet");
    assert.deepEqual(f.words, ["kid-friendly"]);
    assert.equal(f.category?.label, "Dinner");
  });
});

describe("nothing matches everything", () => {
  const ITEMS: PlainItem[] = [
    // Free, Saturday evening, with live music, but not in Gion: 3
    ...["a", "b", "c"].map((n): PlainItem => ({ id: `free-music-downtown-${n}`, kind: "event", title: `Riverbank jazz ${n}`, areaKey: "downtown", category: "events", firstDate: "2027-04-10", startTime: "18:30", admissionText: "Free", factSourced: true })),
    // Paid, Saturday evening, live music, in Gion: 2
    ...["a", "b"].map((n): PlainItem => ({ id: `paid-music-gion-${n}`, kind: "event", title: `Teahouse concert ${n}`, areaKey: "gion", category: "events", firstDate: "2027-04-10", startTime: "19:00", admissionText: "2,000 yen", factSourced: true })),
    // Free, Saturday morning, live music, in Gion: 1
    { id: "free-music-gion-morning", kind: "event", title: "Morning band", areaKey: "gion", category: "events", firstDate: "2027-04-10", startTime: "09:00", admissionText: "Free", factSourced: true },
    // Free, Saturday evening, in Gion, not music: 1
    { id: "free-walk-gion", kind: "event", title: "Lantern walk", areaKey: "gion", category: "events", firstDate: "2027-04-10", startTime: "18:00", admissionText: "Free", factSourced: true },
  ];
  const filters = parse("free live music saturday evening in gion");
  const ctx = { now: WED_10AM, timeZone: TOKYO };

  it("finds nothing, and counts what dropping each one part would find, most first", () => {
    assert.deepEqual(search(ITEMS, filters), []);
    const options = plainRelaxations(ITEMS, filters, ctx);
    assert.deepEqual(
      options.map((o) => [o.kind, o.dropped, o.count]),
      [["area", "Gion", 3], ["free", "Free", 2], ["part", "Evening", 1], ["category", "Live music", 1]],
    );
  });

  it("each option is the filters with only that one part dropped, and finds what it says", () => {
    for (const option of plainRelaxations(ITEMS, filters, ctx)) {
      assert.equal(search(ITEMS, option.filters).length, option.count);
      assert.equal(plainChips(option.filters).length, plainChips(filters).length - (option.kind === "part" ? 0 : 1));
    }
  });

  it("leaves out a removal that still finds nothing", () => {
    // Dropping the day alone (any day's evening) finds no more than before here, so it is not offered.
    assert.ok(!plainRelaxations(ITEMS, filters, ctx).some((o) => o.kind === "day"));
    const hopeless = parse("free sushi saturday evening in gion");
    assert.deepEqual(plainRelaxations(ITEMS, hopeless, ctx).map((o) => o.kind), ["category"]);
    assert.deepEqual(plainRelaxations([], filters, ctx), []);
  });

  it("offers dropping a text word too", () => {
    const withWord = parse("quiet live music saturday evening in gion");
    const options = plainRelaxations(ITEMS, withWord, ctx);
    assert.deepEqual(options.map((o) => [o.kind, o.word ?? null, o.count]), [["word", "quiet", 2]]);
  });

  it("says in words what found nothing", () => {
    assert.equal(nothingHeadline(filters), "Nothing free for live music on Saturday evening in Gion.");
    assert.equal(nothingHeadline(parse("quiet dinner tonight")), 'Nothing for dinner matching "quiet" tonight.');
    assert.equal(nothingHeadline(parse("free this weekend")), "Nothing free this weekend.");
  });
});

describe("the picker keeps the plan's day", () => {
  const ITEMS: PlainItem[] = [
    { id: "sat-event", kind: "event", title: "Lantern walk", category: "events", firstDate: "2027-04-10", startTime: "18:00" },
    { id: "sat-dateonly", kind: "event", title: "Spring festival", category: "events", firstDate: "2027-04-10" },
    { id: "mon-event", kind: "event", title: "Monday talk", category: "events", firstDate: "2027-04-12", startTime: "18:00" },
    { id: "garden", kind: "place", title: "Garden", category: "do", hoursText: `8:30${DASH}17:00` },
    { id: "tea", kind: "place", title: "Tea house", category: "eat" },
  ];
  const ctx = { now: WED_10AM, timeZone: TOKYO };
  const day = { iso: "2027-04-10", label: "Sat 10 Apr" };
  const ids = (text: string, planDay: typeof day | null = day) => filterForPlanDay(ITEMS, parse(text), planDay, ctx).map((i) => i.id);

  it("dated items must fall on the plan's day; places with no date stay in", () => {
    assert.deepEqual(ids(""), ["sat-event", "sat-dateonly", "garden", "tea"]);
  });

  it("a part of day holds a place to its stored hours on that day", () => {
    assert.deepEqual(ids("evening"), ["sat-event"]);
    assert.deepEqual(ids("morning"), ["garden"]);
  });

  it("a day the traveler typed wins over the plan's day, and no plan day means the filters as typed", () => {
    // The garden's stored hours cover Monday, so it is in; the tea house's hours are unknown.
    assert.deepEqual(ids("monday"), ["mon-event", "garden"]);
    assert.deepEqual(ids("", null), ITEMS.map((i) => i.id));
  });

  it("the day is called by the plan's own words", () => {
    const f: PlainFilters = { ...EMPTY_PLAIN_FILTERS, when: { kind: "date", iso: day.iso, label: day.label }, part: "evening" };
    assert.equal(whenLabel(f), "Sat 10 Apr evening");
    assert.equal(nothingHeadline(f), "Nothing on Sat 10 Apr evening.");
  });
});
