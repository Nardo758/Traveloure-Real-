/**
 * The R3 board reads ONE occasion layout keyed by the RESOLVED picker group (ledger
 * `2026-12-02-r3-occasion-layouts-shell`). The trip entry is the V23 / V1 shape, unchanged;
 * hosted events / moments / celebrations / group travel are the V16–V18 shell entries.
 *
 * The page resolves an occasion ROW first (`experienceGroupFor`), so a proposal draws V17 even
 * though `proposal` is not the moments default slug. `occasionLayoutForSlug` still exists for
 * callers that only hold a slug; it is NOT the page's source of truth.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SLIP_REFUSAL_MESSAGES } from "../../lib/trip-slip";
import { NEXT_QUESTION_COPY } from "../../lib/next-question";
import { experienceGroupFor } from "../../../../shared/experience-group";
import {
  TRIP_LAYOUT,
  isOccasionLayout,
  occasionLayoutForGroup,
  occasionLayoutForSlug,
  r3LayoutFooter,
  r3NextSentence,
} from "../r3-occasion-layout";

test("the trip layout is the V23 board: day columns, the map, and the three counts", () => {
  assert.equal(TRIP_LAYOUT.columns, "days");
  assert.deepEqual([...TRIP_LAYOUT.panels], ["map"]);
  assert.deepEqual([...TRIP_LAYOUT.chips], ["where", "when", "who", "staying", "pace"]);
  assert.deepEqual([...TRIP_LAYOUT.next], ["where", "dates", "party", "stay", "flight"]);
  assert.deepEqual([...TRIP_LAYOUT.footer], ["days", "stops", "ideas"]);
  // board-landing-v2 (planning board, journey 2): the Calendar pill is dropped; the day columns already are the calendar.
  assert.deepEqual(TRIP_LAYOUT.views.map((v) => v.label), ["Days and map", "Days only", "Map only"]);
  assert.equal(r3LayoutFooter(TRIP_LAYOUT, { days: 3, stops: 0, ideas: 0 }), "3 days \u00b7 0 stops \u00b7 0 ideas");
  assert.equal(
    r3LayoutFooter(TRIP_LAYOUT, { days: 0, stops: 0, ideas: 0 }, { omitZeroDays: true }),
    "0 stops \u00b7 0 ideas",
  );
  // The trip entry leaves the occasion-only fields empty/unused.
  assert.equal(TRIP_LAYOUT.eyebrow, "");
  assert.deepEqual([...TRIP_LAYOUT.tools], []);
  assert.equal(isOccasionLayout(TRIP_LAYOUT), false);
});

test("the Next sentences are the ones already stamped, not a new draft", () => {
  assert.equal(r3NextSentence("where"), SLIP_REFUSAL_MESSAGES.destination_missing);
  assert.equal(r3NextSentence("dates"), "when are you going? Add your dates and the days will follow.");
  assert.equal(r3NextSentence("party"), NEXT_QUESTION_COPY.party.sentence.replace(/^Next:\s*/, ""));
});

test("V16 hosted event: event columns, the stamped eyebrow, the board's tool order", () => {
  const l = occasionLayoutForGroup("hosted_events");
  assert.equal(l.group, "hosted_events");
  assert.equal(l.columns, "events");
  assert.equal(l.eyebrow, "Your plan \u00b7 Hosted event");
  assert.deepEqual([...l.tools], ["the_venue", "run_of_show", "guest_invites", "vendor_contracts", "budget", "checklist"]);
  // V16 omits Arrivals & split groups.
  assert.ok(!l.tools.includes("arrivals_split_groups"));
  assert.deepEqual([...l.chips], []);
  assert.deepEqual([...l.next], []);
  assert.deepEqual([...l.views], []);
  assert.deepEqual([...l.panels], ["checklist", "budget"], "PR C: Checklist above Budget");
  assert.deepEqual([...l.footer], []);
  assert.equal(isOccasionLayout(l), true);
});

test("V17 moment: one hour list, no Getting home chip", () => {
  const l = occasionLayoutForGroup("moments");
  assert.equal(l.columns, "hours");
  assert.equal(l.eyebrow, "Your plan \u00b7 One evening");
  assert.deepEqual([...l.tools], ["the_reservation", "timing_check", "budget", "checklist"]);
  // The 9 Nov ruling wins over the board: Getting home draws nothing until it is built.
  assert.ok(!l.tools.includes("getting_home"));
  assert.deepEqual([...l.panels], ["checklist"], "PR C: V17 draws Checklist, no budget panel");
  assert.deepEqual([...l.views], []);
  assert.deepEqual([...l.footer], []);
});

test("V18 celebration: one single column, no lodging / stay / pace / flight chrome", () => {
  const l = occasionLayoutForGroup("celebrations");
  assert.equal(l.columns, "single");
  assert.equal(l.eyebrow, "Your plan \u00b7 Celebration");
  assert.deepEqual([...l.tools], ["the_venue", "guests", "vendors", "budget", "checklist"]);
  for (const absent of ["where_to_stay", "travel_party", "pace", "getting_there", "shared_lodging"] as const) {
    assert.ok(!l.tools.includes(absent as any), `${absent} is not celebration chrome`);
  }
  assert.deepEqual([...l.panels], ["checklist"], "PR C: V18 celebration draws Checklist, no budget panel");
  assert.deepEqual([...l.views], []);
  assert.deepEqual([...l.footer], []);
});

test("V18 group getaway: day columns, Split activities and Who pays what as chips", () => {
  const l = occasionLayoutForGroup("group_travel");
  assert.equal(l.columns, "days");
  assert.equal(l.eyebrow, "Your plan \u00b7 Group getaway");
  assert.deepEqual([...l.tools], ["getting_there", "shared_lodging", "whos_coming", "split_activities", "who_pays_what", "checklist"]);
  assert.deepEqual([...l.panels], ["checklist"], "Dec 7: the group board draws the shared Checklist rail");
  assert.deepEqual([...l.views], []);
  assert.deepEqual([...l.footer], []);
});

test("the fallback is still the trip board: plain_plan, null, undefined, unknown", () => {
  for (const group of ["plain_plan", null, undefined] as const) {
    assert.equal(occasionLayoutForGroup(group), TRIP_LAYOUT, String(group));
  }
  assert.equal(occasionLayoutForGroup("nonsense" as any), TRIP_LAYOUT);
});

test("a resolved group drives the layout — a proposal is V17, not trips", () => {
  const proposalRow = { slug: "proposal", defaultDuration: "day", defaultGuests: false, defaultStops: "one" };
  assert.equal(experienceGroupFor(proposalRow), "moments");
  assert.equal(occasionLayoutForGroup(experienceGroupFor(proposalRow)), occasionLayoutForGroup("moments"));

  const weddingRow = { slug: "wedding", defaultDuration: "range", defaultGuests: true, defaultStops: "many", rolesNeeded: ["venue"] };
  assert.equal(experienceGroupFor(weddingRow), "hosted_events");
  assert.equal(occasionLayoutForGroup(experienceGroupFor(weddingRow)).columns, "events");

  const birthdayRow = { slug: "birthday", defaultDuration: "day", defaultGuests: true, defaultStops: "one" };
  assert.equal(experienceGroupFor(birthdayRow), "celebrations");
  assert.equal(occasionLayoutForGroup(experienceGroupFor(birthdayRow)).columns, "single");

  const retreatRow = { slug: "retreats", defaultDuration: "range", defaultGuests: true, defaultStops: "many", rolesNeeded: [] };
  assert.equal(experienceGroupFor(retreatRow), "group_travel");
  assert.equal(occasionLayoutForGroup(experienceGroupFor(retreatRow)).columns, "days");
  assert.equal(occasionLayoutForGroup(experienceGroupFor(retreatRow)).group, "group_travel");

  // A non-default slug in a resolved group does NOT fall back to trips (the defect this fixes).
  assert.equal(occasionLayoutForGroup(experienceGroupFor({ ...proposalRow, slug: "date-night-other" })).group, "moments");
  assert.equal(occasionLayoutForGroup(experienceGroupFor(weddingRow)).group, "hosted_events");
});

test("occasionLayoutForSlug remains for slug-only callers; it only knows a group's default slug", () => {
  assert.equal(occasionLayoutForSlug("travel"), TRIP_LAYOUT, "the trips default slug");
  assert.equal(occasionLayoutForSlug("wedding").group, "hosted_events");
  assert.equal(occasionLayoutForSlug("date-night").group, "moments");
  assert.equal(occasionLayoutForSlug("birthday").group, "celebrations");
  assert.equal(occasionLayoutForSlug("retreats").group, "group_travel");
  assert.equal(occasionLayoutForSlug("proposal"), TRIP_LAYOUT, "a non-default slug is not the page's source of truth");
  assert.equal(occasionLayoutForSlug(null), TRIP_LAYOUT);
});
