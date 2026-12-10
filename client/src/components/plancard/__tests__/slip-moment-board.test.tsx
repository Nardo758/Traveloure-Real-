/**
 * Slip conformance — the Moment board (boards rev 15; ledger `2026-10-08-slip-moment-board`).
 *
 *   MO1  "evening" only when every timed stop starts at or after 17:00, on a one-day plan
 *   MO2  the optimizer card's Moment title, and an intro only for a timed, LOCKED anchor
 *   MO3  the sketch line counts stops and needs at least one
 *   MO4  the anchor card prints only what the row carries ("19:30 · fixed" only when locked)
 *   MO5  the one-day window reads "Fri Nov 13, 2026 · one evening"
 *   MO6  the board optimizer card: badges, coral CTA testid kept, no "where you stay" on a Moment
 *   MO7  the tray marks a done tool with ✓ and leaves the rest outlined
 * Run: npx tsx --test client/src/components/plancard/__tests__/slip-moment-board.test.tsx
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GuestTripProvider } from "@/contexts/GuestTripContext";
import { momentLeadIntro, momentLeadTitle, momentSketchLine, momentSpanWord } from "@/lib/slip-moment";
import { momentAnchorTimeLine } from "@/components/plan/MomentAnchorCard";
import { OptimizerLead, findingBadge, LEAD_ZERO_NO_STAY } from "@/components/plan/OptimizerLead";
import { ToolsTray } from "@/components/plan/ToolsTray";
import type { ToolKey } from "@shared/group-manifest";
import { SlipHeaderMeta } from "../SlipHeaderMeta";
import { ReservationSheet, hourOptions, planDays, splitAnchor } from "@/components/r3/ReservationSheet";
import { HourBoard } from "@/components/r3/HourBoard";
import { ADD_PICKER_GOOGLE_MAX_RESULTS, ADD_PICKER_MAX_RESULTS, addTargetLine } from "@/components/r3/AddItemPicker";
import { paymentBandCents } from "@/components/r3/PaymentBand";

(globalThis as any).React = React;
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const wrap = (el: React.ReactElement) =>
  renderToString(React.createElement(QueryClientProvider, { client: new QueryClient() }, React.createElement(GuestTripProvider, null, el)));

describe("QW-5 — the Moment anchor survives the map view", () => {
  it("the anchor card is not gated on the list view", () => {
    const src = readFileSync(new URL("../SlipView.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(src, /momentAnchor && slipView === "list"/);
    assert.match(src, /momentAnchor \? \(/);
  });
});

describe("Moment board", () => {
  it("MO1 the span word", () => {
    assert.equal(momentSpanWord("2026-11-13", "2026-11-13", [{ time: "17:00" }, { time: "22:00" }]), "evening");
    assert.equal(momentSpanWord("2026-11-13", "2026-11-13", [{ time: "12:30" }, { time: "19:30" }]), "day");
    assert.equal(momentSpanWord("2026-11-13", "2026-11-13", []), "day", "no timed stop ⇒ never 'evening'");
    assert.equal(momentSpanWord("2026-11-13", "2026-11-14", [{ time: "19:00" }]), null);
  });

  it("MO2 title and intro", () => {
    assert.equal(momentLeadTitle("evening"), "Make the evening flow");
    assert.equal(momentLeadTitle(null), "Make it flow");
    assert.match(String(momentLeadIntro({ time: "19:30", locked: true })), /around 19:30, which stays fixed/);
    assert.equal(momentLeadIntro({ time: "19:30" }), null, "unlocked ⇒ Optimize may move it ⇒ no 'fixed'");
    assert.equal(momentLeadIntro({ time: "", locked: true }), null);
    assert.equal(momentLeadIntro(null), null);
  });

  it("MO3 the sketch line", () => {
    assert.equal(momentSketchLine(4), "4 stops · around your reservation");
    assert.equal(momentSketchLine(1), "1 stop · around your reservation");
    assert.equal(momentSketchLine(0), null);
  });

  it("MO4 the anchor card's time line", () => {
    assert.equal(momentAnchorTimeLine({ time: "19:30", locked: true }), "19:30 · fixed");
    assert.equal(momentAnchorTimeLine({ time: "19:30" }), "19:30");
    assert.equal(momentAnchorTimeLine({ time: "" }), null);
  });

  it("MO5 the one-day window", () => {
    const html = wrap(
      React.createElement(SlipHeaderMeta, {
        tripId: "t", startDate: "2026-11-13", endDate: "2026-11-13", datesConfirmed: true, isOwner: true,
        partyLabel: "2 people", eventCount: 0, daySpan: "evening",
      }),
    );
    assert.equal(text(html), "Fri Nov 13, 2026 · one evening · 2 people");
  });

  it("MO6 the board optimizer card", () => {
    const fee = { feeCents: 599, currency: "USD", coveredByTripPass: false, aiDisabled: false } as any;
    const findings = [
      { kind: "closed_on_arrival", count: 2, days: [2, 4] },
      { kind: "walking_saved_km", count: 6, days: [1], est: true },
    ] as any;
    const html = renderToString(
      React.createElement(OptimizerLead, { tone: "board", findings, hasPricedItems: false, fee, onClick: () => {}, onLocalExpert: () => {} }),
    );
    assert.match(html, /data-lead-tone="board"/);
    assert.match(html, /data-testid="slip-action-optimize"/);
    assert.match(html, /optimizer-lead-local-expert/);
    assert.deepEqual(findingBadge(findings[0]), { badge: "2", rest: "stops are reached when they're closed" });
    assert.equal(findingBadge(findings[1]).badge, "↓");
    const moment = renderToString(
      React.createElement(OptimizerLead, { tone: "board", findings: [], coverage: { complete: true, unlocated: [] }, hasPricedItems: false, fee, onClick: () => {}, title: "Make the evening flow", noStay: true }),
    );
    assert.match(text(moment), /Make the evening flow/);
    assert.ok(text(moment).includes(LEAD_ZERO_NO_STAY));
    assert.doesNotMatch(text(moment), /where you stay/);
  });

  it("MO7 the tray's done tool", () => {
    const html = wrap(
      React.createElement(ToolsTray, {
        tripId: "t", group: "moments", occasionSlug: null, isHidden: false, whereToStay: null,
        trip: { destination: "Kyoto", startDate: null, endDate: null }, flags: {}, doneTools: new Set<ToolKey>(["the_reservation"]),
      }),
    );
    assert.match(html, /data-testid="tool-chip-the_reservation"[^>]*data-tool-done="true"[^>]*>The reservation<!-- --> ✓/);
    assert.doesNotMatch(html, /data-testid="tool-chip-timing_check"[^>]*data-tool-done/);
  });
});

describe("Reservation sheet", () => {
  const trip = { title: "Kyoto", destination: "Kyoto", startDate: "2026-12-09", endDate: "2026-12-11", datesConfirmed: true };
  const sheet = (isOwner: boolean, anchors: unknown[] = [], builtAroundName: string | null = null) => {
    const client = new QueryClient({ defaultOptions: { queries: { queryFn: async () => ({}) } } });
    client.setQueryData(["/api/trips/t/anchors"], anchors);
    return text(renderToString(
      React.createElement(QueryClientProvider, { client }, React.createElement(ReservationSheet, {
        tripId: "t", trip, isOwner, builtAroundName,
      })),
    ));
  };

  it("R1 day/hour helpers use the plan's own calendar", () => {
    assert.deepEqual(planDays(trip), ["2026-12-09", "2026-12-10", "2026-12-11"]);
    assert.deepEqual(planDays({ ...trip, datesConfirmed: false }), []);
    assert.deepEqual(splitAnchor("2026-12-09T15:00:00"), { day: "2026-12-09", hour: "15:00" });
    assert.equal(hourOptions().length, 24);
  });

  it("R2 a guest sees rows and no controls, and no anchor/temporal wording", () => {
    const out = sheet(false);
    assert.match(out, /Arrival and departure/);
    assert.match(out, /Nothing fixed yet\./);
    assert.doesNotMatch(out, /Build around a location|Add a reservation|Change|Remove/);
    assert.doesNotMatch(out, /anchor|temporal/i);
  });

  it("R3 an owner sees Part A and the filled rows", () => {
    const out = sheet(true, [
      { id: "a1", tripId: "t", anchorType: "flight_arrival", anchorDatetime: "2026-12-09T15:00:00", location: "Kyoto Station", description: null },
      { id: "c1", tripId: "t", anchorType: "dinner_reservation", anchorDatetime: "2026-12-09T19:00:00", location: "Kikunoi", description: "Dinner at Kikunoi" },
    ], "Kodai-ji");
    assert.match(out, /Built around Kodai-ji/);
    assert.match(out, /Arrival/);
    assert.match(out, /Wed 9 Dec, 3 PM/);
    assert.match(out, /Dinner at Kikunoi/);
    assert.ok(out.includes("Add a reservation"));
  });

  it("R4 the fixed row has no drag handle and no overflow menu", () => {
    const hour = readFileSync("client/src/components/r3/HourBoard.tsx", "utf8");
    assert.match(hour, /r3-hour-fixed/);
    assert.doesNotMatch(hour, /GripVertical|StopMenu|draggable/);
    assert.match(hour, /onFixedTime/);
  });

  it("R5 an empty hour list still renders, with both Add controls and the Ideas count", () => {
    const html = renderToString(
      React.createElement(HourBoard, {
        lines: [],
        mode: "hours",
        hasStops: false,
        ideas: [],
        onAdd: () => {},
        onAddIdea: () => {},
      }),
    );
    assert.match(html, /data-testid="r3-hour-empty"/);
    assert.match(html, /data-testid="r3-hour-add"/);
    assert.match(html, /data-testid="r3-hour-ideas-add"/);
    assert.match(text(html), /0 · no time yet/);
  });

  it("R6 the picker target line follows the chosen day or Ideas", () => {
    assert.equal(addTargetLine({ dayNumber: 1, label: "Tue 8 Dec" }), "Adding to: Tue 8 Dec");
    assert.equal(addTargetLine({ dayNumber: null, label: "Ideas" }), "Adding to: Ideas");
  });

  it("QA-036: the payment band reads this plan's cart, and both Finalize buttons run the finalize flow", () => {
    const band = readFileSync("client/src/components/r3/PaymentBand.tsx", "utf8");
    assert.match(band, /\/api\/cart\?tripId=/);
    assert.equal(paymentBandCents({ itemCount: 0, amountDue: "85.00" }), null);
    assert.equal(paymentBandCents({ itemCount: 1, amountDue: "85.00" }), 8500);
    assert.match(band, /paymentBandCents\(data\)/);
    assert.match(band, /data-testid="r3-payment-band"/);
    const surface = readFileSync("client/src/pages/r3/PlanningSurface.tsx", "utf8");
    assert.match(surface, /useFinalizeMutation/);
    assert.equal((surface.match(/onClick=\{runFinalize\}/g) ?? []).length, 2);
    const detail = readFileSync("client/src/pages/service-detail.tsx", "utf8");
    assert.match(detail, /for \(let attempt = 0; attempt < 2; attempt\+\+\)/);
    assert.match(detail, /lastError instanceof Error \? lastError\.message/);
    assert.match(detail, /showRefusal\(lastError, "Couldn't open checkout"/);
  });

  it("CT-3/CT-5/CT-6: picker default time, Home colon copy, and Ideas never re-render as stops", () => {
    const picker = readFileSync("client/src/components/r3/AddItemPicker.tsx", "utf8");
    assert.match(picker, /<option value="">No time<\/option>/);
    assert.match(picker, /aria-label="Time"/);
    assert.match(picker, /overflow-y-auto pt-2/);
    assert.equal(ADD_PICKER_MAX_RESULTS, 20);
    assert.equal(ADD_PICKER_GOOGLE_MAX_RESULTS, 5);
    assert.match(picker, /params.set\("limit", String\(ADD_PICKER_MAX_RESULTS\)\)/);
    assert.match(picker, /\.slice\(0, ADD_PICKER_MAX_RESULTS\)/);
    assert.match(picker, /\.slice\(0, ADD_PICKER_GOOGLE_MAX_RESULTS\)/);
    // No Places call until the traveler taps "Search Google for more": the picker starts and
    // resets on open at source=platform, and only that button's press flips it to all.
    assert.match(picker, /useState<"platform" \| "all">\("platform"\)/);
    assert.match(picker, /setSource\("platform"\)/);
    assert.match(picker, /setSource\("all"\)/);
    assert.match(picker, /params\.set\("sources", source === "platform" \? "platform" : "all"\)/);
    const route = readFileSync("server/routes/content.routes.ts", "utf8");
    assert.match(route, /requestedLimit/);
    assert.match(route, /const googleLimit = requestedLimit \? Math\.min\(5, requestedLimit\) : 15/);
    assert.match(route, /searchWorkspacePlaces\(searchQuery, includedType, googleLimit\)/);
    assert.match(route, /results\.slice\(0, requestedLimit\)/);
    const platformArm = route.slice(route.indexOf("if (includePlatform)"), route.indexOf("if (includeGoogle)"));
    assert.doesNotMatch(platformArm, /searchWorkspacePlaces/);
    const googleArm = route.slice(route.indexOf("if (includeGoogle)"));
    assert.match(googleArm, /searchWorkspacePlaces/);
    const comingUp = readFileSync("client/src/components/dashboard/ComingUp.tsx", "utf8");
    assert.match(comingUp, /something has a date: a plan start, an event, a payment cutoff\./);
    assert.doesNotMatch(comingUp, /has a date —/);
    const surface = readFileSync("client/src/pages/r3/PlanningSurface.tsx", "utf8");
    assert.match(surface, /const dayItems: any\[\]/);
    assert.match(surface, /items: dayItems/);
  });
});
