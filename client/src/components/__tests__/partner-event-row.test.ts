/**
 * A partner row on the events calendar has no city-events page
 * (ledger `2026-10-21-event-card-partner-area`).
 *
 * V31 part 2b: a partner row STILL opens the shared Details view (the card's own fields), but it names no page of ours:
 * no page read, no Add, no Share. The gates live in EventDetails and in the row's add.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PARTNER_COMMISSION_NOTE } from "../../lib/browse-supply";

test("PR1: a partner row opens Details with no page, add or share, and no commission sentence", () => {
  const src = readFileSync(path.join(process.cwd(), "client/src/components/events/WhatsOn.tsx"), "utf8");
  assert.equal(src.includes(PARTNER_COMMISSION_NOTE), false);
  assert.match(src, /events-row-partner-/);
  // V31 2b: every event row (partner included) opens the shared Details view from its own control.
  assert.match(src, /<DetailsButton event=\{event\} onOpen=\{\(\) => onDetails\(event\)\} \/>/);
  // The add stays gated on partner at the row; the page read, Add and Share are gated again inside EventDetails.
  assert.match(src, /event\.partner \? null : <EventAddButton/);
  const details = readFileSync(path.join(process.cwd(), "client/src/components/details/EventDetails.tsx"), "utf8");
  assert.match(details, /enabled: open && !!sourceId && !partner/);
  // The add and the Share are both gated on a row of ours that is not a partner's.
  assert.match(details, /addNode:\s*\n\s*sourceId && !partner \?/);
  assert.match(details, /\.\.\.\(sourceId && !partner \? \{ share:/);
});
