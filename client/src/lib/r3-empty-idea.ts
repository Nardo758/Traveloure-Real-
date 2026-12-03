/**
 * + Add on the empty shell. A trip cannot be minted without a destination
 * (`trips.destination` is NOT NULL). `itinerary_items.day_number` is also NOT NULL,
 * so the item this press saves uses day 1 — the column's current unplaced home —
 * until a later change files an undated add in Ideas. No new sentence lives here.
 */
export type EmptyIdeaStep =
  | { step: "ask-city" }
  | { step: "ask-title" }
  | { step: "save"; title: string; citySlug: string };

/** What + Add does next. A closed city is not a destination, so it still asks. */
export function emptyIdeaStep(input: { title: string; citySlug: string | null; cityOpen: boolean }): EmptyIdeaStep {
  const title = input.title.trim().slice(0, 255);
  if (!input.citySlug || !input.cityOpen) return { step: "ask-city" };
  if (!title) return { step: "ask-title" };
  return { step: "save", title, citySlug: input.citySlug };
}

/**
 * The existing itinerary-items body. Day 1 is temporary: the column cannot store a
 * null day yet, and the follow-up migration is what moves this row into Ideas.
 */
export function emptyIdeaItemBody(title: string): { title: string; itemType: "activity"; dayNumber: 1; status: "planned" } {
  return { title: title.trim().slice(0, 255), itemType: "activity", dayNumber: 1, status: "planned" };
}
