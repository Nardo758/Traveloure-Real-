/**
 * The R3 board reads one occasion layout. The trip entry is the V23 / V1 shape. A group with no
 * entry, and a slug that is not a group's default, use that same trip entry.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SLIP_REFUSAL_MESSAGES } from "../../lib/trip-slip";
import { NEXT_QUESTION_COPY } from "../../lib/next-question";
import {
  TRIP_LAYOUT,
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
  assert.deepEqual(TRIP_LAYOUT.views.map((v) => v.label), ["Days and map", "Days only", "Map only", "Calendar"]);
  assert.equal(r3LayoutFooter(TRIP_LAYOUT, { days: 3, stops: 0, ideas: 0 }), "3 days \u00b7 0 stops \u00b7 0 ideas");
  assert.equal(
    r3LayoutFooter(TRIP_LAYOUT, { days: 0, stops: 0, ideas: 0 }, { omitZeroDays: true }),
    "0 stops \u00b7 0 ideas",
  );
});

test("the Next sentences are the ones already stamped, not a new draft", () => {
  assert.equal(r3NextSentence("where"), SLIP_REFUSAL_MESSAGES.destination_missing);
  assert.equal(r3NextSentence("dates"), "when are you going? Add your dates and the days will follow.");
  assert.equal(r3NextSentence("party"), NEXT_QUESTION_COPY.party.sentence.replace(/^Next:\s*/, ""));
});

test("an unknown or non-trip occasion falls back to the trip layout", () => {
  for (const group of ["moments", "celebrations", "hosted_events", "group_travel", "plain_plan", null, undefined] as const) {
    assert.equal(occasionLayoutForGroup(group), TRIP_LAYOUT, String(group));
  }
  assert.equal(occasionLayoutForSlug("travel"), TRIP_LAYOUT, "the trips default slug");
  assert.equal(occasionLayoutForSlug("wedding"), TRIP_LAYOUT, "a hosted event still draws the trip board");
  assert.equal(occasionLayoutForSlug("proposal"), TRIP_LAYOUT);
  assert.equal(occasionLayoutForSlug(null), TRIP_LAYOUT);
});
