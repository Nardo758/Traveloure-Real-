/**
 * The "What you've told us" strip's per-fact edit: which chip may be edited, and what its control is called.
 *
 * F1 (approved, Dec 10): the label of a chip's edit control is `Change {fact}`. A chip is a button only when it has
 * an editor; a guest never gets one (ruling D).
 *
 * "Where" is editable ONLY while the plan has no stops (ruling 2): changing the city of a plan with stops is a bigger
 * change than this board covers, so the pencil is hidden the moment a stop exists.
 *
 * Staying and pace have no editor in this lane: the stay picker is the board-travel-time lane's (ruling: launch with
 * area picks only) and pace is not a stored field. They keep their text and draw no pencil, and that is stated here
 * rather than left to a reader to guess.
 */
export type FactKey = "where" | "when" | "who" | "staying" | "pace";

export const FACT_EDIT_COPY = {
  change: (fact: string) => `Change ${fact}`,
} as const;

/** F10 and F12: what a dates change says when it moves stops, and when it keeps their days. */
export const R3_CHANGE_COPY = {
  nothingRemoved: "Nothing is removed. You can move them to a day again.",
  stopsKeepDays: "Your stops keep their days.",
} as const;

/** board-landing strings L1-L5 (approved Dec 10). */
export const R3_LANDING_COPY = {
  whereTo: "Where to?",
  today: "Today",
  noPlanLine: "Pick a city and your board opens with its days ready to fill.",
  start: "Start with what you already know: a booking, a place or an idea.",
  addStop: "Add a stop",
  pickFromIdeas: (n: number) => `Pick from your ideas (${n})`,
  // board-landing-v2 V1-V4 (approved Dec 10). "Look around first" is RETIRED by v2 and no longer drawn anywhere.
  waitlist: "Waitlist",
  open: "Open",
  tapCity: "Tap a city to start your plan.",
  pinsAppear: "Pins appear as you add stops.",
} as const;

export function factEditable(input: {
  key: FactKey;
  isOwner: boolean;
  /** The plan's day stops. Where is the only chip whose editor depends on them. */
  stopCount: number;
}): boolean {
  if (!input.isOwner) return false;
  switch (input.key) {
    case "where":
      return input.stopCount === 0;
    case "when":
    case "who":
      return true;
    case "staying":
    case "pace":
      return false;
    default:
      return false;
  }
}

/** The label an edit control announces: F1. */
export function factChangeLabel(fact: string): string {
  return FACT_EDIT_COPY.change(fact);
}

/**
 * L9-L12: the board's "Next:" line carries the sentence's QUESTION only ("Next: who's coming?"), and the detail the
 * sentence adds stays in the sheet. Every sentence in `NEXT_QUESTION_COPY` opens with its question, so the line is
 * derived, never a second copy of the copy. A sentence with no question mark is left whole.
 */
export function boardNextLine(sentence: string): string {
  const beforeQuestion = sentence.split("?")[0];
  return beforeQuestion && beforeQuestion !== sentence ? `${beforeQuestion}?` : sentence;
}

/** Guests see the chip and nothing else: no pencil, no button, no edit target. */
export function factHasEditor(input: { key: FactKey; isOwner: boolean; stopCount: number }): boolean {
  return factEditable(input);
}

/**
 * F2 and F3: the Who chip's value, "2 adults, 1 child". Adults lead; children are named only when there are some.
 * A plan that has not stated its adults answers "" and the caller falls back to what it already showed.
 */
export function partyLine(input: { adults?: number | null; kids?: number | null; petCount?: number | null; petKind?: string | null }): string {
  const adults = Number(input.adults ?? 0);
  if (!Number.isInteger(adults) || adults < 1) return "";
  const kids = Number(input.kids ?? 0);
  const parts = [adults === 1 ? "1 adult" : `${adults} adults`];
  if (Number.isInteger(kids) && kids >= 1) parts.push(kids === 1 ? "1 child" : `${kids} children`);
  const pets = petLine(input);
  if (pets) parts.push(pets);
  return parts.join(", ");
}

/**
 * The pets part of the Who chip: "1 dog", "2 dogs", "1 pet", "2 pets". "" when the plan states no pet, so the chip
 * says nothing (never "0 pets"). The kind is the traveler's own word; it is made plural only when it is one plain
 * word, and anything else ("dog and cat") reads "{n} pets".
 */
export function petLine(input: { petCount?: number | null; petKind?: string | null }): string {
  const n = Number(input.petCount ?? 0);
  if (!Number.isInteger(n) || n < 1) return "";
  const kind = String(input.petKind ?? "").trim().toLowerCase();
  if (!kind) return n === 1 ? "1 pet" : `${n} pets`;
  if (n === 1) return `1 ${kind}`;
  return /^[a-z]+$/.test(kind) && !kind.endsWith("s") ? `${n} ${kind}s` : `${n} pets`;
}
