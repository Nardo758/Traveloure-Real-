/**
 * The "To book" pill and its Book link: ONE component, and the hour / event / day / phone wiring that mounts it.
 *
 * Pure render assertions for the four gates (owner, dates, waitlist, guest) plus source pins for the wiring a
 * render test cannot reach without a browser: each board mounts `ToBookCta`, the line models carry their plan row,
 * and the hour and event rows carry `data-stop-id` so the readiness chips can scroll to them.
 *
 * No network, no database, no AI, no mail, no Stripe.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
// tsconfig keeps `jsx: preserve`, so tsx compiles a component's JSX to the classic factory: the global is the
// convention every render test in this repo uses (see client/src/components/__tests__).
import * as React from "react";
(globalThis as any).React = React;
import { ToBookCta } from "../../components/r3/ToBookCta";
import { r3HourLines, r3EventColumns } from "../r3-occasion-columns";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/** A bookable stop: `r3StopIsBookable` asks for a service id, and nothing else is "to book". */
const bookable = { id: "s1", name: "Nishiki Market", providerServiceId: "svc-1", startTime: "18:00" };

test("the CTA: an owner on a dated plan gets the pill and the link", () => {
  const out = renderToString(
    createElement(ToBookCta, { stop: bookable, isOwner: true, hasDates: true, onBookStop: () => {} }),
  );
  assert.match(out, /data-testid="r3-stop-to-book"/);
  assert.match(out, />To book</);
  assert.match(out, /data-testid="r3-stop-book-link"/);
  assert.match(out, />Book</);
});

test("the CTA: no dates draws nothing at all (the day board's own gate)", () => {
  const out = renderToString(
    createElement(ToBookCta, { stop: bookable, isOwner: true, hasDates: false, onBookStop: () => {} }),
  );
  assert.equal(out, "");
});

test("the CTA: a guest sees neither the pill nor the link", () => {
  const out = renderToString(
    createElement(ToBookCta, { stop: bookable, isOwner: false, hasDates: true, onBookStop: () => {} }),
  );
  assert.equal(out, "");
});

test("the CTA: waitlist (no onBookStop) keeps the pill and draws no link", () => {
  const out = renderToString(createElement(ToBookCta, { stop: bookable, isOwner: true, hasDates: true }));
  assert.match(out, /data-testid="r3-stop-to-book"/);
  assert.doesNotMatch(out, /r3-stop-book-link/);
});

test("the CTA: a booked stop is not to book", () => {
  const out = renderToString(
    createElement(ToBookCta, {
      stop: { ...bookable, booking: { id: "b1" } },
      isOwner: true,
      hasDates: true,
      onBookStop: () => {},
    }),
  );
  assert.equal(out, "");
});

test("the CTA: a stop nobody books draws nothing", () => {
  const out = renderToString(
    createElement(ToBookCta, { stop: { id: "s2", name: "Walk" }, isOwner: true, hasDates: true, onBookStop: () => {} }),
  );
  assert.equal(out, "");
});

test("the CTA: a quoted stop is not to book either", () => {
  const out = renderToString(
    createElement(ToBookCta, {
      stop: bookable,
      quotes: [{ itineraryItemId: "s1", lifecycle: "quoted" }],
      isOwner: true,
      hasDates: true,
      onBookStop: () => {},
    }),
  );
  assert.equal(out, "");
});

test("the CTA carries the board's own test id stem", () => {
  const out = renderToString(
    createElement(ToBookCta, { stop: bookable, isOwner: true, hasDates: true, onBookStop: () => {}, testId: "r3-event", variant: "phone" }),
  );
  assert.match(out, /data-testid="r3-event-to-book"/);
  assert.match(out, /data-testid="r3-event-book-link"/);
  assert.match(out, /min-h-11/);
});

test("every board mounts the one component, not a copy", () => {
  for (const file of [
    "client/src/components/r3/DaysBoard.tsx",
    "client/src/components/r3/PhoneDays.tsx",
    "client/src/components/r3/HourBoard.tsx",
    "client/src/components/r3/EventBoard.tsx",
  ]) {
    const src = read(file);
    assert.match(src, /import \{ ToBookCta \} from "@\/components\/r3\/ToBookCta"/, `${file} imports the one component`);
    assert.match(src, /<ToBookCta/, `${file} mounts it`);
    assert.match(src, /quotes=\{quotes\}/, `${file} passes the quotes`);
    assert.match(src, /isOwner=\{isOwner\}/, `${file} passes the owner fact`);
    assert.match(src, /onBookStop=\{onBookStop\}/, `${file} passes the one book action`);
  }
});

test("no board keeps a second copy of the pill markup", () => {
  for (const file of [
    "client/src/components/r3/DaysBoard.tsx",
    "client/src/components/r3/PhoneDays.tsx",
    "client/src/components/r3/HourBoard.tsx",
    "client/src/components/r3/EventBoard.tsx",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /READINESS_COPY\.toBookPill/, `${file} draws no pill of its own`);
  }
});

test("the hour and event line models carry their plan row", () => {
  const lines = r3HourLines({
    items: [{ id: "i1", name: "Nishiki Market", startTime: "18:00" }],
    fixedTimes: [{ kind: "fixed", fixedKind: "reservation", anchorId: "a1", dayKey: "2027-06-01", hour: "19:00", label: "Dinner" }],
    dayKey: "2027-06-01",
  });
  const stopLine = lines.find((l) => l.id === "i1");
  assert.equal(stopLine?.stop?.id, "i1", "a stop line carries its row");
  const fixedLine = lines.find((l) => l.kind === "fixed");
  assert.equal(fixedLine?.stop, undefined, "a fixed row carries no row, so it can never draw a pill");

  const cols = r3EventColumns(
    [{ id: "e1", title: "Ceremony" }],
    [{ id: "i2", name: "Nishiki Market", userExperienceId: "e1" }],
  );
  assert.equal(cols[0]?.lines[0]?.stop?.id, "i2", "an event line carries its row");
});

test("the boards expose data-stop-id on the rows they draw", () => {
  assert.match(read("client/src/components/r3/HourBoard.tsx"), /data-stop-id=\{line\.stop\?\.id/);
  assert.match(read("client/src/components/r3/EventBoard.tsx"), /data-stop-id=\{line\.stop\?\.id/);
  assert.match(read("client/src/components/r3/DaysBoard.tsx"), /data-stop-id=\{String\(stop\?\.id/);
  assert.match(read("client/src/components/r3/PhoneDays.tsx"), /data-stop-id=\{String\(stop\?\.id/);
});

test("the hour and single boards get the same gates as the day board", () => {
  const src = read("client/src/pages/r3/PlanningSurface.tsx");
  const hour = src.match(/<HourBoard[\s\S]*?\/>/g) ?? [];
  assert.equal(hour.length, 2, "the hours and the single board are both mounted");
  for (const block of hour) {
    assert.match(block, /quotes=\{quotes\}/);
    assert.match(block, /isOwner=\{isOwner\}/);
    assert.match(block, /hasDates=\{datesConfirmed\}/);
    assert.match(block, /onBookStop=\{bookStop\}/);
  }
});

test("the readiness counts read every row those boards draw", () => {
  const src = read("client/src/pages/r3/PlanningSurface.tsx");
  // The hour, single and event boards render `dayItems` (every day's activities), so the counts are taken over every
  // column, never a slice, and the same rows carry the pills. A slice here made a two-day one-evening plan report
  // "1 to book" while the board drew two.
  assert.doesNotMatch(src, /columns\.slice\(0, 1\)/);
  assert.match(src, /const readiness = r3Readiness\(\{\r?\n\s+columns,/);
  assert.match(src, /stopCount: stops\.length,/);
  const lines = src.match(/<EventBoard[^>]*\/>/) ?? [];
  assert.equal(lines.length, 1, "the event board is mounted once");
  assert.match(lines[0], /hasDates=\{datesConfirmed\}/);
  assert.match(lines[0], /onBookStop=\{bookStop\}/);
});
