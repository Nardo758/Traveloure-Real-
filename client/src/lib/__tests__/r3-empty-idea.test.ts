/**
 * + Add on the empty shell. No city yet asks for one. A city with no name asks for the
 * name. Both together save, and the item body uses day 1 because day_number is NOT NULL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyIdeaItemBody, emptyIdeaStep } from "../r3-empty-idea";

test("an idea with no open city asks for a destination and writes nothing", () => {
  assert.deepEqual(emptyIdeaStep({ title: "Nishiki Market", citySlug: null, cityOpen: false }), { step: "ask-city" });
  assert.deepEqual(emptyIdeaStep({ title: "Nishiki Market", citySlug: "porto", cityOpen: false }), { step: "ask-city" });
  assert.deepEqual(emptyIdeaStep({ title: "", citySlug: null, cityOpen: false }), { step: "ask-city" });
});

test("an open city with no name asks for the idea, then both save", () => {
  assert.deepEqual(emptyIdeaStep({ title: "  ", citySlug: "kyoto", cityOpen: true }), { step: "ask-title" });
  assert.deepEqual(emptyIdeaStep({ title: "  Nishiki Market  ", citySlug: "kyoto", cityOpen: true }), {
    step: "save",
    title: "Nishiki Market",
    citySlug: "kyoto",
  });
});

test("the saved item uses the existing rail and lands on day 1", () => {
  assert.deepEqual(emptyIdeaItemBody("Nishiki Market"), {
    title: "Nishiki Market",
    itemType: "activity",
    dayNumber: 1,
    status: "planned",
  });
  assert.equal(emptyIdeaItemBody(`x${"y".repeat(300)}`).title.length, 255);
});
