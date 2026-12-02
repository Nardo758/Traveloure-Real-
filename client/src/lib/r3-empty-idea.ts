/**
 * + Add on the empty shell. A trip cannot be minted without a destination
 * (`trips.destination` is NOT NULL). The item this press saves has no day
 * (`dayNumber: null`) so it lands in Ideas. No new sentence lives here.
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

/** The existing itinerary-items body. No day was chosen, so the row is an Idea. */
export function emptyIdeaItemBody(title: string): { title: string; itemType: "activity"; dayNumber: null; status: "planned" } {
  return { title: title.trim().slice(0, 255), itemType: "activity", dayNumber: null, status: "planned" };
}
