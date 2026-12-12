/**
 * The board's Share control is the owner share flow, not a decorative button.
 *
 * Ledger 2026-12-08-plan-share-rsvp, D1. This is a source assertion because the board is a
 * data-driven surface: the control must be a `SharePopover` trigger, and there must be no
 * second, handler-less `r3-share` button left behind by the old header.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const SURFACE = path.join(ROOT, "client/src/pages/r3/PlanningSurface.tsx");

test("the board Share trigger opens SharePopover and has no dead handler", () => {
  const src = fs.readFileSync(SURFACE, "utf8");
  assert.match(
    src,
    /<SharePopover\s+tripId=\{tripId\}\s+trigger=\{shareTrigger\("r3-share"\)\}/,
    "the desktop Share trigger must be the plan-share popover",
  );
  assert.doesNotMatch(
    src,
    /data-testid="r3-share"[^>]*>\s*Share\s*<\/button>/,
    "the old handler-less Share button must be gone",
  );
});
