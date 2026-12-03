/**
 * V24 Fix 1: `?draft=ai` must start the draft on the R3 board, not only on the legacy Trip Slip.
 *
 * Pricing's "Draft it with AI" mints a plan and lands on `/plans/:id?draft=ai`. The one consumer is
 * `useSlipFreeDraft`; before this fix it was mounted only by the legacy rail / empty board, so the V24 default
 * board silently never drafted. This is a SOURCE pin (the same cheap style as `ai-draft-failure.test.tsx`):
 * the surface must import the ONE hook, call it with the board's plan, and mount its own two nodes. The hook's
 * behaviour (dates gate, POST, refetch, toasts) is already proven by its own suites; this pin refuses a second
 * draft implementation or a new visible control on the board.
 *
 * Run: npx tsx --test client/src/pages/r3/__tests__/draft-ai-mount.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync("client/src/pages/r3/PlanningSurface.tsx", "utf8");

describe("the R3 planning surface mounts the one free-draft action", () => {
  it("imports useSlipFreeDraft from its one module and calls it with the board's plan", () => {
    assert.match(SRC, /import\s*\{\s*useSlipFreeDraft\s*\}\s*from\s*"@\/components\/plan\/useSlipFreeDraft"/);
    assert.match(SRC, /const draft = useSlipFreeDraft\(/);
    assert.match(SRC, /id:\s*tripId/);
    assert.match(SRC, /destination:\s*trip\?\.destination/);
    assert.match(SRC, /datesConfirmed:\s*trip\?\.datesConfirmed/);
  });

  it("renders the hook's existing dates panel and failure alert inside the board", () => {
    assert.match(SRC, /\{draft\.datesPanel\}/);
    assert.match(SRC, /\{draft\.failureAlert\}/);
  });

  it("adds no new draft control and no new copy on the board", () => {
    assert.doesNotMatch(SRC, /Quick draft/);
    assert.doesNotMatch(SRC, /Draft added to your plan/);
    assert.doesNotMatch(SRC, /button-plan-draft-ai/);
  });
});
