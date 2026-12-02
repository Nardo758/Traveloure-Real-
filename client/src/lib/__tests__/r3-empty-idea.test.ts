/**
 * + Add on the empty shell. No city yet asks for one. A city with no name asks for the
 * name. Both together save, and the item body has no day so it lands in Ideas.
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

test("the saved item uses the existing rail and has no day", () => {
  assert.deepEqual(emptyIdeaItemBody("Nishiki Market"), {
    title: "Nishiki Market",
    itemType: "activity",
    dayNumber: null,
    status: "planned",
  });
  assert.equal(emptyIdeaItemBody(`x${"y".repeat(300)}`).title.length, 255);
});
